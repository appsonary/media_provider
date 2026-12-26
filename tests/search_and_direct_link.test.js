// media-provider/tests/search_and_direct_link.test.js
const test = require('node:test');
const assert = require('node:assert');
const { api, resetProviderHarness } = require('./helpers/providerApiHarness');
const provider = require('../src/index');

const originalSearchTracks = api.searchTracks;
const originalSearchTracksPage = api.searchTracksPage;

test.beforeEach(async () => {
  resetProviderHarness();
  });

test.afterEach(() => {
  api.searchTracks = originalSearchTracks;
  api.searchTracksPage = originalSearchTracksPage;
});

test('Flow 2: Infinite Radio getRelatedTracks returns related tracks', async () => {
  const origFetch = global.fetch;
  try {
    global.fetch = async (url) => {
      if (typeof url === 'string' && url.includes('youtubei/v1/next')) {
        return {
          ok: true,
          status: 200,
          json: async () => ({
            contents: {
              singleColumnMusicWatchNextResultsRenderer: {
                tabbedRenderer: {
                  watchNextTabbedResultsRenderer: {
                    tabs: [
                      {
                        tabRenderer: {
                          content: {
                            musicQueueRenderer: {
                              content: {
                                playlistPanelRenderer: {
                                  contents: [
                                    {
                                      playlistPanelVideoRenderer: {
                                        videoId: 'rel_1',
                                        title: { runs: [{ text: 'Adventure of a Lifetime' }] },
                                        shortBylineText: { runs: [{ text: 'Coldplay' }] },
                                        lengthText: { runs: [{ text: '4:23' }] },
                                        thumbnail: { thumbnails: [{ url: 'https://example.com/rel1.jpg' }] },
                                      },
                                    },
                                    {
                                      playlistPanelVideoRenderer: {
                                        videoId: 'rel_2',
                                        title: { runs: [{ text: 'Paradise' }] },
                                        shortBylineText: { runs: [{ text: 'Coldplay' }] },
                                        lengthText: { runs: [{ text: '4:38' }] },
                                        thumbnail: { thumbnails: [{ url: 'https://example.com/rel2.jpg' }] },
                                      },
                                    },
                                  ],
                                },
                              },
                            },
                          },
                        },
                      },
                    ],
                  },
                },
              },
            },
          }),
        };
      }
      return origFetch(url);
    };

    const related = await api.getRelatedTracks('coldplay_1');
    assert.strictEqual(related.length, 2, 'Should return 2 related tracks');
    assert.strictEqual(related[0].id, 'rel_1');
    assert.strictEqual(related[0].title, 'Adventure of a Lifetime');
    assert.strictEqual(related[1].id, 'rel_2');
    assert.strictEqual(related[1].title, 'Paradise');
  } finally {
    global.fetch = origFetch;
  }
});

test('Flow 2: searchTracksPage paginates InnerTube results to at least 30 unique tracks and Load More appends without duplicates', async () => {
  const origFetch = global.fetch;
  const makePageItems = (start, count, token) => {
    const items = Array.from({ length: count }, (_, idx) => {
      const n = start + idx;
      return {
        videoRenderer: {
          videoId: `vid_${n}`,
          title: { runs: [{ text: `Track ${n}` }] },
          shortBylineText: { runs: [{ text: `Artist ${n}` }] },
          lengthText: { runs: [{ text: '3:15' }] },
          thumbnail: { thumbnails: [{ url: `https://example.com/${n}.jpg` }] },
        },
      };
    });
    if (token) {
      items.push({
        continuationItemRenderer: {
          continuationEndpoint: { continuationCommand: { token } },
        },
      });
    }
    return items;
  };

  try {
    global.fetch = async (url, init) => {
      if (typeof url === 'string' && url.includes('youtube.com/youtubei/v1/search')) {
        const body = JSON.parse(init?.body || '{}');
        const token = body.continuation || null;
        if (!token) {
          return {
            ok: true,
            status: 200,
            json: async () => ({
              contents: {
                sectionListRenderer: {
                  contents: [
                    {
                      itemSectionRenderer: {
                        contents: makePageItems(1, 19, null),
                        continuations: [{ nextContinuationData: { continuation: 'tok_p2' } }],
                      },
                    },
                  ],
                  continuations: [{ reloadContinuationData: { continuation: 'reload_ignored' } }],
                },
              },
            }),
          };
        }
        if (token === 'tok_p2') {
          return {
            ok: true,
            status: 200,
            json: async () => ({
              continuationContents: {
                itemSectionContinuation: {
                  // Includes overlapping vid_19 to verify dedup
                  contents: makePageItems(19, 19, null),
                  continuations: [{ nextContinuationData: { continuation: 'tok_p3' } }],
                },
              },
            }),
          };
        }
        if (token === 'tok_p3') {
          return {
            ok: true,
            status: 200,
            json: async () => ({
              onResponseReceivedCommands: [
                {
                  appendContinuationItemsAction: {
                    continuationItems: makePageItems(38, 19, 'tok_p4'),
                  },
                },
              ],
            }),
          };
        }
        if (token === 'tok_p4') {
          return {
            ok: true,
            status: 200,
            json: async () => ({
              onResponseReceivedCommands: [
                {
                  appendContinuationItemsAction: {
                    continuationItems: makePageItems(57, 19, null),
                  },
                },
              ],
            }),
          };
        }
      }
      return origFetch(url, init);
    };

    const firstBatch = await api.searchTracksPage('lofi', { targetCount: 30 });
    assert.ok(firstBatch.tracks.length >= 30, `Expected >= 30 initial tracks, got ${firstBatch.tracks.length}`);
    assert.strictEqual(new Set(firstBatch.tracks.map((t) => t.id)).size, firstBatch.tracks.length);
    assert.strictEqual(firstBatch.continuationToken, 'tok_p3');

    const seenIds = new Set(firstBatch.tracks.map((t) => t.id));
    const secondBatch = await api.searchTracksPage('lofi', {
      targetCount: 30,
      continuationToken: firstBatch.continuationToken,
      excludeIds: seenIds,
    });
    assert.ok(secondBatch.tracks.length >= 30, `Expected >= 30 load-more tracks, got ${secondBatch.tracks.length}`);
    assert.ok(
      secondBatch.tracks.every((t) => !seenIds.has(t.id)),
      'Load more batch must exclude tracks already returned in earlier batches'
    );
    assert.strictEqual(secondBatch.continuationToken, null);
  } finally {
    global.fetch = origFetch;
  }
});


test('Flow 2: searchArtists parses YouTube Music WEB_REMIX payload, defaults to 12, filters UC browseIds, deduplicates and upgrades thumbnail', async () => {
  const originalFetch = global.fetch;
  try {
    const makeArtistEntry = (idx, id, name) => ({
      musicResponsiveListItemRenderer: {
        navigationEndpoint: { browseEndpoint: { browseId: id } },
        flexColumns: [
          { musicResponsiveListItemFlexColumnRenderer: { text: { runs: [{ text: name }] } } },
          { musicResponsiveListItemFlexColumnRenderer: { text: { runs: [{ text: `Artista • ${idx}M ouvintes` }] } } },
        ],
        thumbnail: {
          musicThumbnailRenderer: {
            thumbnail: {
              thumbnails: [
                { url: `https://lh3.googleusercontent.com/artist_${idx}=w120-h120-p-l90-rj` },
              ],
            },
          },
        },
      },
    });

    const rawItems = [
      makeArtistEntry(0, 'VL_not_an_artist', 'Playlist Ignorada'),
      makeArtistEntry(0, 'MPREb_album_1', 'Álbum Ignorado'),
      makeArtistEntry(1, 'UC_1', 'Charlie Brown Jr.'),
      makeArtistEntry(1, 'UC_1', 'Charlie Brown Jr.'), // duplicata por id
      makeArtistEntry(1, 'UC_1_DUP', 'charlie brown jr.'), // duplicata por nome normalizado
      makeArtistEntry(2, 'UC_2', 'Chorão'),
      makeArtistEntry(3, 'UC_3', 'Raimundos'),
      makeArtistEntry(4, 'UC_4', 'CPM 22'),
      makeArtistEntry(5, 'UC_5', 'O Rappa'),
      makeArtistEntry(6, 'UC_6', 'Detonautas'),
      makeArtistEntry(7, 'UC_7', 'NX Zero'),
      makeArtistEntry(8, 'UC_8', 'Pitty'),
      makeArtistEntry(9, 'UC_9', 'Skank'),
      makeArtistEntry(10, 'UC_10', 'Jota Quest'),
      makeArtistEntry(11, 'UC_11', 'Capital Inicial'),
      makeArtistEntry(12, 'UC_12', 'Legião Urbana'),
      makeArtistEntry(13, 'UC_13', 'Artista Extra 13'),
    ];

    global.fetch = async () => ({
      ok: true,
      status: 200,
      json: async () => ({
        contents: {
          tabbedSearchResultsRenderer: {
            tabs: [
              {
                tabRenderer: {
                  content: {
                    sectionListRenderer: {
                      contents: [{ musicShelfRenderer: { contents: rawItems } }],
                    },
                  },
                },
              },
            ],
          },
        },
      }),
    });

    const artists = await api.searchArtists('Charlie Brown Jr');
    assert.strictEqual(artists.length, 12, 'Must default to at most 12 artists');
    assert.ok(
      artists.every((a) => a.id.startsWith('UC')),
      'Must only accept browseIds starting with UC'
    );
    assert.strictEqual(artists[0].id, 'UC_1');
    assert.strictEqual(artists[0].name, 'Charlie Brown Jr.');
    assert.strictEqual(
      artists[0].thumbnailUrl,
      'https://lh3.googleusercontent.com/artist_1=w240-h240-p-l90-rj'
    );
    assert.strictEqual(artists[11].name, 'Legião Urbana');

    const capped = await api.searchArtists('Charlie Brown Jr', 3);
    assert.strictEqual(capped.length, 3, 'Must respect custom limit');

    // Fallback silencioso em erro HTTP
    global.fetch = async () => ({ ok: false, status: 500 });
    const emptyOnError = await api.searchArtists('Charlie Brown Jr');
    assert.deepStrictEqual(emptyOnError, []);
  } finally {
    global.fetch = originalFetch;
  }
});

test('Flow 2: getArtistProfile prioritizes real Top Tracks from /browse musicShelfRenderer over searchTracks fallback', async () => {
  const originalFetch = global.fetch;
  const originalSearchTracks = api.searchTracks;
  let searchFallbackCalls = 0;

  try {
    api.searchTracks = async () => {
      searchFallbackCalls += 1;
      return [
        {
          id: 'fallback_1',
          title: 'Fallback Track',
          artist: 'Charlie Brown Jr.',
          duration: 200,
          formattedDuration: '3:20',
          thumbnailUrl: 'https://example.com/fb.jpg',
        },
      ];
    };

    global.fetch = async (url) => {
      assert.ok(String(url).includes('/youtubei/v1/browse'));
      return {
        ok: true,
        status: 200,
        json: async () => ({
          header: {
            musicImmersiveHeaderRenderer: {
              thumbnail: {
                musicThumbnailRenderer: {
                  thumbnail: {
                    thumbnails: [{ url: 'https://example.com/cbjr-avatar.jpg' }],
                  },
                },
              },
              description: { runs: [{ text: 'Banda de rock brasileiro.' }] },
              subscriptionButton: {
                subscribeButtonRenderer: {
                  subscriberCountText: { runs: [{ text: '4,5 mi inscritos' }] },
                },
              },
            },
          },
          contents: {
            singleColumnBrowseResultsRenderer: {
              tabs: [
                {
                  tabRenderer: {
                    content: {
                      sectionListRenderer: {
                        contents: [
                          {
                            musicShelfRenderer: {
                              contents: [
                                {
                                  musicResponsiveListItemRenderer: {
                                    playlistItemData: { videoId: 'ceu_azul_id' },
                                    flexColumns: [
                                      {
                                        musicResponsiveListItemFlexColumnRenderer: {
                                          text: { runs: [{ text: 'Céu Azul' }] },
                                        },
                                      },
                                      {
                                        musicResponsiveListItemFlexColumnRenderer: {
                                          text: { runs: [{ text: 'Charlie Brown Jr.' }] },
                                        },
                                      },
                                    ],
                                    fixedColumns: [
                                      {
                                        musicResponsiveListItemFixedColumnRenderer: {
                                          text: { runs: [{ text: '3:19' }] },
                                        },
                                      },
                                    ],
                                    thumbnail: {
                                      musicThumbnailRenderer: {
                                        thumbnail: {
                                          thumbnails: [{ url: 'https://example.com/ceu-azul.jpg' }],
                                        },
                                      },
                                    },
                                  },
                                },
                              ],
                            },
                          },
                        ],
                      },
                    },
                  },
                },
              ],
            },
          },
        }),
      };
    };

    const profile = await api.getArtistProfile('Charlie Brown Jr. Browse', 'UC_cbjr_browse_test');
    assert.strictEqual(profile.avatarUrl, 'https://example.com/cbjr-avatar.jpg');
    assert.strictEqual(profile.topTracks.length, 1);
    assert.strictEqual(profile.topTracks[0].id, 'ceu_azul_id');
    assert.strictEqual(profile.topTracks[0].title, 'Céu Azul');
    assert.strictEqual(profile.topTracks[0].formattedDuration, '3:19');
    assert.strictEqual(
      searchFallbackCalls,
      0,
      'Must prioritize /browse musicShelfRenderer tracks without calling searchTracks fallback'
    );
  } finally {
    global.fetch = originalFetch;
    api.searchTracks = originalSearchTracks;
  }
});


function buildInnerTubeTracksFetchMock(trackSpecs, continuationToken = null) {
  const contents = trackSpecs.map((spec, idx) => ({
    videoRenderer: {
      videoId: spec.id || `it_vid_${idx + 1}`,
      title: { runs: [{ text: spec.title }] },
      shortBylineText: { runs: [{ text: spec.artist }] },
      lengthText: { runs: [{ text: spec.duration || '3:45' }] },
      thumbnail: { thumbnails: [{ url: `https://example.com/it_${idx + 1}.jpg` }] },
    },
  }));

  return async (url) => {
    if (typeof url === 'string' && url.includes('youtube.com/youtubei/v1/search')) {
      return {
        ok: true,
        status: 200,
        json: async () => ({
          contents: {
            sectionListRenderer: {
              contents: [
                {
                  itemSectionRenderer: {
                    contents,
                    ...(continuationToken
                      ? { continuations: [{ nextContinuationData: { continuation: continuationToken } }] }
                      : {}),
                  },
                },
              ],
            },
          },
        }),
      };
    }
    throw new Error(`Unexpected fetch URL in artist inference test: ${url}`);
  };
}

test('Flow 2: Artist inference Case A recovers dominant artist when primary artist search is empty (including fan upload "Avenged Sevenfold - Live In The LBC" on "TSTS")', async () => {
  const originalFetch = global.fetch;
  const originalSearchArtists = api.searchArtists;
  const artistCalls = [];

  try {
    const tracks = [
      { title: 'Avenged Sevenfold - Hail to the King', artist: 'Avenged Sevenfold' },
      { title: 'Nightmare', artist: 'Avenged Sevenfold - Topic' },
      { title: 'Avenged Sevenfold - Live In The LBC', artist: 'TSTS' },
      { title: 'Afterlife', artist: 'Avenged SevenfoldVEVO' },
      { title: 'Stanford University Campus Tour', artist: 'Campus Vlog' },
    ];

    // Unit verification of inferDominantArtistFromTracks counting fan upload + Topic + VEVO
    const inferred = api.inferDominantArtistFromTracks(
      tracks.map((t, i) => ({
        id: `a7x_${i}`,
        title: t.title,
        artist: t.artist,
        duration: 240,
        formattedDuration: '4:00',
        thumbnailUrl: 'https://example.com/a7x.jpg',
      }))
    );
    assert.ok(inferred, 'Should infer Avenged Sevenfold');
    assert.strictEqual(inferred.name, 'Avenged Sevenfold');
    assert.strictEqual(inferred.count, 4, 'Fan upload "Avenged Sevenfold - Live In The LBC" on TSTS must be counted');
    assert.strictEqual(inferred.total, 5);

    global.fetch = buildInnerTubeTracksFetchMock(tracks);
    api.searchArtists = async (q, limit) => {
      artistCalls.push({ q, limit });
      if (q === 'avenged stanford') return [];
      if (q === 'Avenged Sevenfold') {
        return [
          {
            id: 'UC_a7x',
            name: 'Avenged Sevenfold',
            subtitle: 'Artista • 12 mi ouvintes mensais',
            thumbnailUrl: 'https://example.com/a7x-avatar.jpg',
          },
        ];
      }
      return [];
    };

    const page = await api.searchTracksPage('avenged stanford', { targetCount: 5 });
    assert.strictEqual(page.tracks.length, 5);
    assert.deepStrictEqual(
      artistCalls.map((c) => c.q),
      ['avenged stanford', 'Avenged Sevenfold'],
      'Should run primary artist search and then fallback with inferred dominant artist'
    );
    assert.strictEqual(page.artists.length, 1);
    assert.strictEqual(page.artists[0].id, 'UC_a7x');
    assert.strictEqual(page.artists[0].name, 'Avenged Sevenfold');

    // Resilience: fallback failure degrades silently to [] without failing track search
    api.searchArtists = async (q) => {
      if (q === 'avenged stanford') return [];
      throw new Error('YTM temporary outage');
    };
    const resilientPage = await api.searchTracksPage('avenged stanford', { targetCount: 5 });
    assert.strictEqual(resilientPage.tracks.length, 5);
    assert.deepStrictEqual(resilientPage.artists, []);
  } finally {
    global.fetch = originalFetch;
    api.searchArtists = originalSearchArtists;
  }
});

test('Flow 2: Artist inference Case B promotes dominant artist on strong divergence ("three days grape" -> "Three Days Grace"), deduplicates by id/name, caps at 12, ignores tribute matches, and preserves primary on fallback failure', async () => {
  const originalFetch = global.fetch;
  const originalSearchArtists = api.searchArtists;
  const artistCalls = [];

  try {
    const tracks = [
      { title: 'I Hate Everything About You', artist: 'Three Days Grace - Topic' },
      { title: 'Animal I Have Become', artist: 'Three Days GraceVEVO' },
      { title: 'Three Days Grace - Never Too Late', artist: 'RockFanChannel' },
      { title: 'Pain', artist: 'Three Days Grace' },
      { title: 'Riot', artist: 'Three Days Grace' },
      { title: 'Grapevine', artist: 'Big Moochie Grape' },
      { title: 'Omaha', artist: 'Moby Grape' },
      { title: 'Random Rock Mix', artist: 'Rock Mixes' },
    ];

    global.fetch = buildInnerTubeTracksFetchMock(tracks);
    api.searchArtists = async (q) => {
      artistCalls.push(q);
      if (q === 'three days grape') {
        return [
          { id: 'UC_big_grape', name: 'Big Moochie Grape', thumbnailUrl: 'https://example.com/g1.jpg' },
          { id: 'UC_moby_grape', name: 'Moby Grape', thumbnailUrl: 'https://example.com/g2.jpg' },
          { id: 'UC_tribute', name: 'The Three Days Grace Tribute', thumbnailUrl: 'https://example.com/tr.jpg' },
          ...Array.from({ length: 10 }, (_, i) => ({
            id: `UC_prim_extra_${i + 1}`,
            name: `Primary Extra ${i + 1}`,
            thumbnailUrl: '',
          })),
        ];
      }
      if (q === 'Three Days Grace') {
        return [
          { id: 'UC_tdg', name: 'Three Days Grace', thumbnailUrl: 'https://example.com/tdg.jpg' },
          { id: 'UC_saint', name: 'Saint Asonia', thumbnailUrl: 'https://example.com/sa.jpg' },
          { id: 'UC_big_grape_dup', name: 'big moochie grape', thumbnailUrl: 'https://example.com/g1b.jpg' },
          { id: 'UC_moby_grape', name: 'Moby Grape Official', thumbnailUrl: 'https://example.com/g2b.jpg' },
        ];
      }
      return [];
    };

    const page = await api.searchTracksPage('three days grape', { targetCount: 8 });
    assert.deepStrictEqual(
      artistCalls,
      ['three days grape', 'Three Days Grace'],
      'Tribute band in primary results must not suppress Case B fallback'
    );
    assert.strictEqual(page.artists.length, 12, 'Merged Case B results must cap at 12');
    assert.deepStrictEqual(
      page.artists.slice(0, 5).map((a) => a.name),
      ['Three Days Grace', 'Saint Asonia', 'big moochie grape', 'Moby Grape Official', 'The Three Days Grace Tribute'],
      'Inferred artist must be promoted to top and duplicates by both id and name removed'
    );
    assert.strictEqual(
      page.artists.filter((a) => a.id === 'UC_moby_grape').length,
      1,
      'Duplicate by identical id must be removed'
    );

    // Resilience in Case B: fallback error preserves primaryArtists
    api.searchArtists = async (q) => {
      if (q === 'three days grape') {
        return [{ id: 'UC_big_grape', name: 'Big Moochie Grape', thumbnailUrl: '' }];
      }
      throw new Error('Fallback timeout');
    };
    const errorFallbackPage = await api.searchTracksPage('three days grape', { targetCount: 8 });
    assert.deepStrictEqual(
      errorFallbackPage.artists.map((a) => a.id),
      ['UC_big_grape'],
      'Case B fallback failure must preserve primaryArtists'
    );
  } finally {
    global.fetch = originalFetch;
    api.searchArtists = originalSearchArtists;
  }
});

test('Flow 2: Artist inference respects 12-track sample cap, does not misattribute normal "Other - Artist" titles, and works on fetchFallbackBatch', async () => {
  const originalFetch = global.fetch;
  const originalSearchArtists = api.searchArtists;

  try {
    // 1. Sample cap: first 12 tracks are heterogeneous (max 1/12), tracks 13..20 are all the same artist -> must return null
    const cappedTracks = [
      ...Array.from({ length: 12 }, (_, idx) => ({
        id: `cap_h_${idx}`,
        title: `Unique Song ${idx}`,
        artist: `Unique Artist ${idx}`,
        duration: 200,
        formattedDuration: '3:20',
        thumbnailUrl: '',
      })),
      ...Array.from({ length: 8 }, (_, idx) => ({
        id: `cap_late_${idx}`,
        title: `Late Hit ${idx}`,
        artist: 'Late Dominant Artist',
        duration: 200,
        formattedDuration: '3:20',
        thumbnailUrl: '',
      })),
    ];
    assert.strictEqual(
      api.inferDominantArtistFromTracks(cappedTracks),
      null,
      'Must only inspect the first 12 tracks'
    );

    // 2. Normal "OtherArtist - TargetArtist" song title must NOT be reassigned to TargetArtist
    const nonLiveDashTracks = [
      { id: 'n1', title: 'Song 1', artist: 'Target Band', duration: 200, formattedDuration: '3:20', thumbnailUrl: '' },
      { id: 'n2', title: 'Song 2', artist: 'Target Band', duration: 200, formattedDuration: '3:20', thumbnailUrl: '' },
      { id: 'n3', title: 'Other Artist - Target Band', artist: 'Other Artist', duration: 200, formattedDuration: '3:20', thumbnailUrl: '' },
      { id: 'n4', title: 'Unrelated 1', artist: 'Singer A', duration: 200, formattedDuration: '3:20', thumbnailUrl: '' },
      { id: 'n5', title: 'Unrelated 2', artist: 'Singer B', duration: 200, formattedDuration: '3:20', thumbnailUrl: '' },
    ];
    assert.strictEqual(
      api.inferDominantArtistFromTracks(nonLiveDashTracks),
      null,
      'Normal "OtherArtist - TargetBand" title must not be reassigned to reach count >= 3'
    );

    // 3. fetchFallbackBatch path: InnerTube search fails -> Invidious fallback succeeds -> Case A still infers artist
    const artistCalls = [];
    global.fetch = async (url) => {
      if (typeof url === 'string' && url.includes('youtube.com/youtubei/v1/search')) {
        return { ok: false, status: 503, statusText: 'Service Unavailable' };
      }
      if (typeof url === 'string' && url.includes('/api/v1/search')) {
        return {
          ok: true,
          status: 200,
          json: async () => [
            { videoId: 'fb_1', title: 'Avenged Sevenfold - Nightmare', author: 'Avenged Sevenfold', lengthSeconds: 374 },
            { videoId: 'fb_2', title: 'Avenged Sevenfold - Afterlife', author: 'Avenged Sevenfold', lengthSeconds: 353 },
            { videoId: 'fb_3', title: 'Avenged Sevenfold - Live In The LBC', author: 'TSTS', lengthSeconds: 500 },
            { videoId: 'fb_4', title: 'Random Clip', author: 'Other', lengthSeconds: 180 },
          ],
        };
      }
      throw new Error(`Unexpected URL: ${url}`);
    };
    api.searchArtists = async (q) => {
      artistCalls.push(q);
      if (q === 'avenged stanford') return [];
      if (q === 'Avenged Sevenfold') {
        return [{ id: 'UC_a7x', name: 'Avenged Sevenfold', thumbnailUrl: 'https://example.com/a7x.jpg' }];
      }
      return [];
    };

    const page = await api.searchTracksPage('avenged stanford', { targetCount: 4 });
    assert.strictEqual(page.tracks.length, 4);
    assert.deepStrictEqual(artistCalls, ['avenged stanford', 'Avenged Sevenfold']);
    assert.strictEqual(page.artists.length, 1);
    assert.strictEqual(page.artists[0].name, 'Avenged Sevenfold');
  } finally {
    global.fetch = originalFetch;
    api.searchArtists = originalSearchArtists;
  }
});

test('Flow 2: Artist inference anti-hallucination does not call fallback on heterogeneous tracks or generic artists', async () => {
  const originalFetch = global.fetch;
  const originalSearchArtists = api.searchArtists;
  const artistCalls = [];

  try {
    const heterogeneousTracks = Array.from({ length: 12 }, (_, idx) => ({
      title: `Random Clip ${idx + 1}`,
      artist: `Unique Creator ${idx + 1}`,
    }));

    global.fetch = buildInnerTubeTracksFetchMock(heterogeneousTracks);
    api.searchArtists = async (q) => {
      artistCalls.push(q);
      return [];
    };

    const page = await api.searchTracksPage('xyzqwertyuiop12345', { targetCount: 12 });
    assert.deepStrictEqual(
      artistCalls,
      ['xyzqwertyuiop12345'],
      'Must NOT invoke fallback searchArtists when no artist reaches consensus'
    );
    assert.deepStrictEqual(page.artists, []);

    // Generic artist labels must also be ignored
    const genericTracks = [
      { id: 'g1', title: 'Track 1', artist: 'Artista Desconhecido', duration: 180, formattedDuration: '3:00', thumbnailUrl: '' },
      { id: 'g2', title: 'Track 2', artist: 'Artista Desconhecido', duration: 180, formattedDuration: '3:00', thumbnailUrl: '' },
      { id: 'g3', title: 'Track 3', artist: 'Artista Desconhecido', duration: 180, formattedDuration: '3:00', thumbnailUrl: '' },
      { id: 'g4', title: 'Track 4', artist: 'Various Artists', duration: 180, formattedDuration: '3:00', thumbnailUrl: '' },
      { id: 'g5', title: 'Track 5', artist: 'Vários Artistas', duration: 180, formattedDuration: '3:00', thumbnailUrl: '' },
    ];
    assert.strictEqual(api.inferDominantArtistFromTracks(genericTracks), null);
  } finally {
    global.fetch = originalFetch;
    api.searchArtists = originalSearchArtists;
  }
});

test('Flow 2: Artist inference happy path makes zero extra calls when primary artist already matches or query matches inferred name', async () => {
  const originalFetch = global.fetch;
  const originalSearchArtists = api.searchArtists;
  const artistCalls = [];

  try {
    const cbjrTracks = [
      { title: 'Só os Loucos Sabem', artist: 'Charlie Brown Jr.' },
      { title: 'Céu Azul', artist: 'Charlie Brown Jr. - Topic' },
      { title: 'Dias de Luta, Dias de Glória', artist: 'Charlie Brown Jr.' },
      { title: 'Zóio de Lula', artist: 'Charlie Brown Jr.' },
      { title: 'Papo Reto', artist: 'Charlie Brown Jr.' },
    ];

    global.fetch = buildInnerTubeTracksFetchMock(cbjrTracks);
    api.searchArtists = async (q) => {
      artistCalls.push(q);
      return [
        { id: 'UC_cbjr', name: 'Charlie Brown Jr.', thumbnailUrl: 'https://example.com/cbjr.jpg' },
        { id: 'UC_chorao', name: 'Chorão', thumbnailUrl: 'https://example.com/chorao.jpg' },
      ];
    };

    const page = await api.searchTracksPage('charlie brow jr', { targetCount: 5 });
    assert.strictEqual(
      artistCalls.length,
      1,
      'Must call searchArtists only once when primary results already include the inferred artist'
    );
    assert.strictEqual(page.artists[0].name, 'Charlie Brown Jr.');

    // Query identical to inferred artist name with empty primary must not trigger redundant call
    artistCalls.length = 0;
    api.searchArtists = async (q) => {
      artistCalls.push(q);
      return [];
    };
    const sameQueryPage = await api.searchTracksPage('charlie brown jr.', { targetCount: 5 });
    assert.deepStrictEqual(artistCalls, ['charlie brown jr.']);
    assert.deepStrictEqual(sameQueryPage.artists, []);
  } finally {
    global.fetch = originalFetch;
    api.searchArtists = originalSearchArtists;
  }
});

test('Flow 2: Pagination with continuationToken never invokes searchArtists or artist inference fallback', async () => {
  const originalFetch = global.fetch;
  const originalSearchArtists = api.searchArtists;
  let artistCalls = 0;

  try {
    const tracks = [
      { title: 'Hail to the King', artist: 'Avenged Sevenfold' },
      { title: 'Nightmare', artist: 'Avenged Sevenfold' },
      { title: 'Afterlife', artist: 'Avenged Sevenfold' },
      { title: 'Bat Country', artist: 'Avenged Sevenfold' },
    ];

    global.fetch = buildInnerTubeTracksFetchMock(tracks);
    api.searchArtists = async () => {
      artistCalls += 1;
      return [{ id: 'UC_a7x', name: 'Avenged Sevenfold', thumbnailUrl: '' }];
    };

    const page = await api.searchTracksPage('avenged stanford', {
      targetCount: 4,
      continuationToken: 'page_2_token',
    });

    assert.strictEqual(page.tracks.length, 4);
    assert.strictEqual(artistCalls, 0, 'Pagination must not trigger artist search or fallback');
    assert.strictEqual(page.artists, undefined);
  } finally {
    global.fetch = originalFetch;
    api.searchArtists = originalSearchArtists;
  }
});

test('Flow 2: extractYouTubeUrlVideoId parses valid single-video URLs and rejects text, playlists, and other hosts', () => {
  assert.strictEqual(
    provider.extractYouTubeUrlVideoId('https://www.youtube.com/watch?v=dQw4w9WgXcQ'),
    'dQw4w9WgXcQ'
  );
  assert.strictEqual(
    provider.extractYouTubeUrlVideoId('https://youtu.be/kJQP7kiw5Fk?si=abc123&t=42'),
    'kJQP7kiw5Fk'
  );
  assert.strictEqual(
    provider.extractYouTubeUrlVideoId('https://music.youtube.com/watch?v=9bZkp7q19f0&list=RDAMVM9bZkp7q19f0'),
    '9bZkp7q19f0'
  );
  assert.strictEqual(
    provider.extractYouTubeUrlVideoId('https://m.youtube.com/shorts/abcdefghijk?feature=share'),
    'abcdefghijk'
  );
  assert.strictEqual(
    provider.extractYouTubeUrlVideoId('https://www.youtube.com/live/1234567890_'),
    '1234567890_'
  );
  assert.strictEqual(
    provider.extractYouTubeUrlVideoId('https://www.youtube.com/embed/a1b2c3d4e5f'),
    'a1b2c3d4e5f'
  );
  assert.strictEqual(
    provider.extractYouTubeUrlVideoId('https://www.youtube.com/v/z9y8x7w6v5u'),
    'z9y8x7w6v5u'
  );
  assert.strictEqual(
    provider.extractYouTubeUrlVideoId('youtu.be/dQw4w9WgXcQ'),
    'dQw4w9WgXcQ'
  );

  // Must reject normal queries, playlists, invalid IDs, and non-YouTube domains
  assert.strictEqual(provider.extractYouTubeUrlVideoId('Charlie Brown Jr'), null);
  assert.strictEqual(provider.extractYouTubeUrlVideoId('dQw4w9WgXcQ'), null);
  assert.strictEqual(
    provider.extractYouTubeUrlVideoId('https://www.youtube.com/playlist?list=PL1234567890'),
    null
  );
  assert.strictEqual(
    provider.extractYouTubeUrlVideoId('https://open.spotify.com/track/dQw4w9WgXcQ'),
    null
  );
  assert.strictEqual(
    provider.extractYouTubeUrlVideoId('https://youtu.be/short'),
    null
  );
  assert.strictEqual(
    provider.extractYouTubeUrlVideoId('https://youtu.be/dQw4w9WgXcQ texto extra'),
    null
  );
});

test('Flow 2: searchTracksPage resolves direct link to exact track + related tracks and uses neutral error message on failure', async () => {
  const originalFetch = global.fetch;
  const originalGetAudioStream = api.getAudioStream;
  const originalGetRelatedTracks = api.getRelatedTracks;
  const originalSearchArtists = api.searchArtists;

  try {
    // Keep test deterministic/offline when verifying exact direct-link fallback without ATV upgrade
    global.fetch = async () => ({ ok: false, status: 404 });
    api.getAudioStream = async (id) => ({
      videoId: id,
      title: 'Como Tudo Deve Ser',
      artist: 'Charlie Brown Jr.',
      duration: 273,
      thumbnailUrl: `https://i.ytimg.com/vi/${id}/hqdefault.jpg`,
      streamUrl: 'https://cdn.example.com/audio.m4a',
      mimeType: 'audio/mp4',
      format: 'm4a',
      bitrate: 128000,
    });
    api.searchArtists = async (q) => [
      {
        id: 'UCcharliebrownjr',
        name: q,
        subtitle: 'Artista',
        thumbnailUrl: 'https://example.com/cbjr.jpg',
      },
    ];
    api.getRelatedTracks = async (id) => [
      // Duplicate of seed must be filtered out
      {
        id,
        title: 'Como Tudo Deve Ser',
        artist: 'Charlie Brown Jr.',
        duration: 273,
        formattedDuration: '4:33',
        thumbnailUrl: 'https://example.com/dup.jpg',
      },
      {
        id: 'rel_track_01',
        title: 'Céu Azul',
        artist: 'Charlie Brown Jr.',
        duration: 199,
        formattedDuration: '3:19',
        thumbnailUrl: 'https://example.com/rel1.jpg',
      },
      {
        id: 'rel_track_02',
        title: 'Só os Loucos Sabem',
        artist: 'Charlie Brown Jr.',
        duration: 206,
        formattedDuration: '3:26',
        thumbnailUrl: 'https://example.com/rel2.jpg',
      },
    ];

    const page = await api.searchTracksPage('https://youtu.be/kJQP7kiw5Fk?si=xyz');
    assert.strictEqual(page.tracks.length, 3);
    assert.strictEqual(page.tracks[0].id, 'kJQP7kiw5Fk');
    assert.strictEqual(page.tracks[0].title, 'Como Tudo Deve Ser');
    assert.strictEqual(page.tracks[0].formattedDuration, '4:33');
    assert.strictEqual(page.tracks[1].id, 'rel_track_01');
    assert.strictEqual(page.tracks[2].id, 'rel_track_02');
    assert.strictEqual(page.artists.length, 1);
    assert.strictEqual(page.artists[0].id, 'UCcharliebrownjr');
    assert.strictEqual(page.continuationToken, null);

    // Unavailable track must throw neutral error message (even when getAudioStream throws AllInstancesFailedError)
    api.getAudioStream = async () => {
      throw new api.AllInstancesFailedError({ 'https://fallback.example': 'HTTP 404' });
    };
    await assert.rejects(
      () => api.searchTracksPage('https://www.youtube.com/watch?v=00000000000'),
      (err) => {
        assert.ok(err instanceof Error);
        assert.strictEqual(err instanceof api.AllInstancesFailedError, false);
        assert.strictEqual(/youtube/i.test(err.message), false, 'Error message must not mention YouTube');
        assert.strictEqual(/v[ií]deo/i.test(err.message), false, 'Error message must not mention vídeo');
        assert.ok(err.message.includes('música'));
        return true;
      }
    );

    // Related tracks failure must never fail the primary direct link resolution
    api.getAudioStream = async (id) => ({
      videoId: id,
      title: 'Faixa Isolada',
      artist: 'Artista Solo',
      duration: 180,
      thumbnailUrl: `https://i.ytimg.com/vi/${id}/hqdefault.jpg`,
      streamUrl: 'https://cdn.example.com/solo.m4a',
      mimeType: 'audio/mp4',
      format: 'm4a',
      bitrate: 128000,
    });
    api.getRelatedTracks = async () => {
      throw new Error('Related endpoint down');
    };
    const resilientPage = await api.searchTracksPage('https://youtu.be/dQw4w9WgXcQ');
    assert.strictEqual(resilientPage.tracks.length, 1);
    assert.strictEqual(resilientPage.tracks[0].id, 'dQw4w9WgXcQ');
    assert.strictEqual(resilientPage.continuationToken, null);
  } finally {
    global.fetch = originalFetch;
    api.getAudioStream = originalGetAudioStream;
    api.getRelatedTracks = originalGetRelatedTracks;
    api.searchArtists = originalSearchArtists;
  }
});

test('Flow 2: Direct link combines primary artist(s) + top related track artists (filtering noise) and falls back to /browse similar artists when only 1 matches', async () => {
  const originalGetAudioStream = api.getAudioStream;
  const originalGetRelatedTracks = api.getRelatedTracks;
  const originalSearchArtists = api.searchArtists;
  const originalFetch = global.fetch;

  try {
    // 1. Cover with dual primary artists + related tracks + fan upload noise
    api.getAudioStream = async (id) => ({
      videoId: id,
      title: 'Ex Factor - Lauryn Hill (Joseph Solomon Cover)',
      artist: 'Joseph Solomon',
      duration: 294,
      thumbnailUrl: `https://i.ytimg.com/vi/${id}/hqdefault.jpg`,
      streamUrl: 'https://cdn.example.com/cover.m4a',
      mimeType: 'audio/mp4',
      format: 'm4a',
      bitrate: 128000,
    });
    api.getRelatedTracks = async () => [
      { id: 'r1', title: 'Doo Wop', artist: 'Lauryn Hill', duration: 240, formattedDuration: '4:00', thumbnailUrl: '' },
      { id: 'r2', title: 'On & On', artist: 'Erykah Badu', duration: 225, formattedDuration: '3:45', thumbnailUrl: '' },
      { id: 'r3', title: 'Bag Lady', artist: 'Erykah Badu', duration: 300, formattedDuration: '5:00', thumbnailUrl: '' },
      { id: 'r4', title: 'Untitled (How Does It Feel)', artist: "D'Angelo", duration: 420, formattedDuration: '7:00', thumbnailUrl: '' },
      { id: 'r5', title: 'Random Live Rip', artist: 'HiddenHalo', duration: 400, formattedDuration: '6:40', thumbnailUrl: '' },
    ];
    api.searchArtists = async (q) => {
      const lower = q.toLowerCase();
      if (lower.includes('lauryn')) {
        return [{ id: 'UClauryn', name: 'Ms. Lauryn Hill', subtitle: 'Artista', thumbnailUrl: 'https://img/lh.jpg' }];
      }
      if (lower.includes('joseph solomon')) {
        return [{ id: 'UCjoseph', name: 'Joseph Solomon', subtitle: 'Artista', thumbnailUrl: 'https://img/js.jpg' }];
      }
      if (lower.includes('erykah')) {
        return [{ id: 'UCerykah', name: 'Erykah Badu', subtitle: 'Artista', thumbnailUrl: 'https://img/eb.jpg' }];
      }
      if (lower.includes('angelo')) {
        return [{ id: 'UCdangelo', name: "D'Angelo", subtitle: 'Artista', thumbnailUrl: 'https://img/da.jpg' }];
      }
      // Noise channel returns an unrelated artist -> must be rejected by strict match
      return [{ id: 'UCunrelated', name: 'Completely Different Band', subtitle: 'Artista', thumbnailUrl: 'https://img/no.jpg' }];
    };

    const hybridPage = await api.searchTracksPage('https://youtu.be/dQw4w9WgXcQ');
    const artistIds = hybridPage.artists.map((a) => a.id);
    assert.ok(artistIds.includes('UCjoseph'), 'Primary uploader artist must be included');
    assert.ok(artistIds.includes('UClauryn'), 'Primary title artist must be included');
    assert.ok(artistIds.includes('UCerykah'), 'Frequent related artist Erykah Badu must be included');
    assert.ok(artistIds.includes('UCdangelo'), 'Related artist D Angelo must be included');
    assert.strictEqual(artistIds.includes('UCunrelated'), false, 'Unrelated noise match must be filtered out');
    // Erykah Badu (2 tracks) must come before D'Angelo (1 track)
    assert.ok(artistIds.indexOf('UCerykah') < artistIds.indexOf('UCdangelo'));

    // 2. Obscure link with 0 related tracks -> only 1 official artist -> /browse fallback pulls similar artists
    api.getAudioStream = async (id) => ({
      videoId: id,
      title: 'Faixa Rara',
      artist: 'Joseph Solomon',
      duration: 200,
      thumbnailUrl: `https://i.ytimg.com/vi/${id}/hqdefault.jpg`,
      streamUrl: 'https://cdn.example.com/rare.m4a',
      mimeType: 'audio/mp4',
      format: 'm4a',
      bitrate: 128000,
    });
    api.getRelatedTracks = async () => [];
    global.fetch = async (url) => {
      if (String(url).includes('/youtubei/v1/browse')) {
        return {
          ok: true,
          status: 200,
          json: async () => ({
            contents: {
              singleColumnBrowseResultsRenderer: {
                tabs: [{
                  tabRenderer: {
                    content: {
                      sectionListRenderer: {
                        contents: [{
                          musicCarouselShelfRenderer: {
                            header: {
                              musicCarouselShelfBasicHeaderRenderer: {
                                title: { runs: [{ text: 'Fãs também curtem' }] },
                              },
                            },
                            contents: [
                              {
                                musicTwoRowItemRenderer: {
                                  title: { runs: [{ text: 'Daniel Caesar' }] },
                                  subtitle: { runs: [{ text: 'Artista' }] },
                                  navigationEndpoint: { browseEndpoint: { browseId: 'UCdanielcaesar' } },
                                  thumbnailRenderer: {
                                    musicThumbnailRenderer: {
                                      thumbnail: { thumbnails: [{ url: 'https://img/dc.jpg' }] },
                                    },
                                  },
                                },
                              },
                              {
                                musicTwoRowItemRenderer: {
                                  title: { runs: [{ text: 'H.E.R.' }] },
                                  subtitle: { runs: [{ text: 'Artista' }] },
                                  navigationEndpoint: { browseEndpoint: { browseId: 'UCherartist' } },
                                  thumbnailRenderer: {
                                    musicThumbnailRenderer: {
                                      thumbnail: { thumbnails: [{ url: 'https://img/her.jpg' }] },
                                    },
                                  },
                                },
                              },
                            ],
                          },
                        }],
                      },
                    },
                  },
                }],
              },
            },
          }),
        };
      }
      throw new Error(`Unexpected fetch: ${url}`);
    };

    const fallbackPage = await api.searchTracksPage('https://youtu.be/kJQP7kiw5Fk');
    assert.deepStrictEqual(
      fallbackPage.artists.map((a) => a.id),
      ['UCjoseph', 'UCdanielcaesar', 'UCherartist']
    );

    // 3. Normal text search returning only 1 artist (e.g. typo "braison tyller" -> Bryson Tiller)
    // must also expand with similar artists via /browse so the shelf never shows a lonely circle
    api.searchArtists = async () => [
      { id: 'UCbrysontiller', name: 'Bryson Tiller', subtitle: 'Artista', thumbnailUrl: 'https://img/bt.jpg' },
    ];
    global.fetch = async (url) => {
      const urlStr = String(url);
      if (urlStr.includes('/youtubei/v1/search')) {
        return {
          ok: true,
          status: 200,
          json: async () => ({
            contents: {
              sectionListRenderer: {
                contents: [{
                  itemSectionRenderer: {
                    contents: [{
                      videoRenderer: {
                        videoId: 'dQw4w9WgXcQ',
                        title: { runs: [{ text: "Bryson Tiller - Don't" }] },
                        shortBylineText: { runs: [{ text: 'Bryson Tiller' }] },
                        lengthText: { runs: [{ text: '3:18' }] },
                        thumbnail: { thumbnails: [{ url: 'https://img/bt.jpg' }] },
                      },
                    }],
                  },
                }],
              },
            },
          }),
        };
      }
      if (urlStr.includes('/youtubei/v1/browse')) {
        return {
          ok: true,
          status: 200,
          json: async () => ({
            contents: {
              singleColumnBrowseResultsRenderer: {
                tabs: [{
                  tabRenderer: {
                    content: {
                      sectionListRenderer: {
                        contents: [{
                          musicCarouselShelfRenderer: {
                            header: {
                              musicCarouselShelfBasicHeaderRenderer: {
                                title: { runs: [{ text: 'Fãs também curtem' }] },
                              },
                            },
                            contents: [
                              {
                                musicTwoRowItemRenderer: {
                                  title: { runs: [{ text: 'PARTYNEXTDOOR' }] },
                                  subtitle: { runs: [{ text: 'Artista' }] },
                                  navigationEndpoint: { browseEndpoint: { browseId: 'UCpartynextdoor' } },
                                  thumbnailRenderer: {
                                    musicThumbnailRenderer: {
                                      thumbnail: { thumbnails: [{ url: 'https://img/pnd.jpg' }] },
                                    },
                                  },
                                },
                              },
                              {
                                musicTwoRowItemRenderer: {
                                  title: { runs: [{ text: 'Bryson Tiller' }] },
                                  subtitle: { runs: [{ text: 'Artista' }] },
                                  navigationEndpoint: { browseEndpoint: { browseId: 'UCbrysontiller' } },
                                  thumbnailRenderer: {
                                    musicThumbnailRenderer: {
                                      thumbnail: { thumbnails: [{ url: 'https://img/bt.jpg' }] },
                                    },
                                  },
                                },
                              },
                            ],
                          },
                        }],
                      },
                    },
                  },
                }],
              },
            },
          }),
        };
      }
      throw new Error(`Unexpected fetch: ${urlStr}`);
    };

    const normalSingleArtistPage = await api.searchTracksPage('braison tyller', { targetCount: 1 });
    assert.deepStrictEqual(
      normalSingleArtistPage.artists.map((a) => a.id),
      ['UCbrysontiller', 'UCpartynextdoor']
    );
  } finally {
    api.getAudioStream = originalGetAudioStream;
    api.getRelatedTracks = originalGetRelatedTracks;
    api.searchArtists = originalSearchArtists;
    global.fetch = originalFetch;
  }
});

test('Provider: getAudioStream Invidious fallback returns complete userAgent and headers and omits cookies', async () => {
  const originalFetch = global.fetch;
  const capturedCredentials = [];
  api.invalidateStreamCache('fallback123');
  try {
    global.fetch = async (url, init) => {
      capturedCredentials.push(init?.credentials);
      const urlStr = String(url);
      if (urlStr.includes('youtube.com/youtubei/v1/')) {
        return { ok: false, status: 503, statusText: 'Unavailable' };
      }
      if (urlStr.includes('/api/v1/videos/fallback123')) {
        return {
          ok: true,
          status: 200,
          json: async () => ({
            title: 'Fallback Song',
            author: 'Fallback Artist',
            lengthSeconds: 190,
            adaptiveFormats: [
              {
                url: 'https://rr1.googlevideo.com/videoplayback?id=fallback123',
                type: 'audio/mp4; codecs="mp4a.40.2"',
                container: 'm4a',
                bitrate: '128000',
              },
            ],
          }),
        };
      }
      return { ok: false, status: 404, statusText: 'Not Found' };
    };

    const result = await api.getAudioStream('fallback123');
    assert.strictEqual(result.streamUrl, 'https://rr1.googlevideo.com/videoplayback?id=fallback123');
    assert.strictEqual(result.userAgent, provider.INNERTUBE_USER_AGENT);
    assert.strictEqual(result.headers?.['User-Agent'], provider.INNERTUBE_USER_AGENT);
    assert.strictEqual(result.headers?.Referer, 'https://www.youtube.com/');
    assert.strictEqual(result.headers?.Origin, 'https://www.youtube.com');
    assert.ok(capturedCredentials.length > 0 && capturedCredentials.every((c) => c === 'omit'), 'All provider fetch calls must omit cookies');
  } finally {
    api.invalidateStreamCache('fallback123');
    global.fetch = originalFetch;
  }
});

test('Song-First YTM: searchTracksPage prioritizes ATV, suppresses duplicate OMV, paginates via __ytm__: cursor and promotes UGC on variant queries', async () => {
  const originalFetch = global.fetch;
  const originalSearchArtists = api.searchArtists;
  const capturedYtmPayloads = [];

  const makeYtmTrackItem = (videoId, title, artist, duration, extraSegment, thumb) => ({
    musicResponsiveListItemRenderer: {
      overlay: {
        musicItemThumbnailOverlayRenderer: {
          content: {
            musicPlayButtonRenderer: {
              playNavigationEndpoint: { watchEndpoint: { videoId } },
            },
          },
        },
      },
      flexColumns: [
        { musicResponsiveListItemFlexColumnRenderer: { text: { runs: [{ text: title }] } } },
        {
          musicResponsiveListItemFlexColumnRenderer: {
            text: {
              runs: [
                {
                  text: artist,
                  navigationEndpoint: { browseEndpoint: { browseId: `UC_${artist.replace(/\s+/g, '')}` } },
                },
                ...(extraSegment ? [{ text: ' • ' }, extraSegment] : []),
                { text: ' • ' },
                { text: duration },
              ],
            },
          },
        },
      ],
      thumbnail: {
        musicThumbnailRenderer: {
          thumbnail: {
            thumbnails: [
              { url: thumb || `https://lh3.googleusercontent.com/${videoId}=w120-h120-l90-rj` },
            ],
          },
        },
      },
    },
  });

  const wrapYtmPage1 = (items, continuation) => ({
    contents: {
      tabbedSearchResultsRenderer: {
        tabs: [
          {
            tabRenderer: {
              content: {
                sectionListRenderer: {
                  contents: [
                    {
                      musicShelfRenderer: {
                        contents: items,
                        ...(continuation
                          ? { continuations: [{ nextContinuationData: { continuation } }] }
                          : {}),
                      },
                    },
                  ],
                },
              },
            },
          },
        ],
      },
    },
  });

  const wrapYtmContinuation = (items, continuation) => ({
    continuationContents: {
      musicShelfContinuation: {
        contents: items,
        ...(continuation
          ? { continuations: [{ nextContinuationData: { continuation } }] }
          : {}),
      },
    },
  });

  try {
    api.searchArtists = async () => [
      { id: 'UC_RaeSremmurd', name: 'Rae Sremmurd', thumbnailUrl: 'https://lh3.googleusercontent.com/rae=w240-h240' },
      { id: 'UC_SwaeLee', name: 'Swae Lee', thumbnailUrl: 'https://lh3.googleusercontent.com/swae=w240-h240' },
    ];

    global.fetch = async (url, init) => {
      const urlStr = String(url);
      if (urlStr.includes('music.youtube.com/youtubei/v1/search')) {
        const body = JSON.parse(init?.body || '{}');
        capturedYtmPayloads.push(body);

        if (body.continuation === 'YTM_SONGS_P2') {
          return {
            ok: true,
            status: 200,
            json: async () =>
              wrapYtmContinuation(
                [
                  makeYtmTrackItem('jH8Yox66CtQ', 'No Type', 'Rae Sremmurd', '3:21'), // duplicate
                  makeYtmTrackItem('atv_song_p2', 'No Flex Zone', 'Rae Sremmurd', '3:51'),
                ],
                null
              ),
          };
        }

        if (body.continuation === 'YTM_VIDEOS_P2') {
          return {
            ok: true,
            status: 200,
            json: async () =>
              wrapYtmContinuation(
                [
                  makeYtmTrackItem(
                    'vid_p2_uniq',
                    'Come Get Her (Live)',
                    'Rae Sremmurd',
                    '3:40',
                    { text: '50 mi visualizações' },
                    'https://i.ytimg.com/vi/vid_p2_uniq/hq720.jpg'
                  ),
                ],
                null
              ),
          };
        }

        if (body.query === 'No Type Rae Sremmurd') {
          if (body.params === 'EgWKAQIIAWoKEAkQChADEAUQBA%3D%3D') {
            return {
              ok: true,
              status: 200,
              json: async () =>
                wrapYtmPage1(
                  [
                    makeYtmTrackItem('jH8Yox66CtQ', 'No Type', 'Rae Sremmurd', '3:21', {
                      text: 'SremmLife',
                      navigationEndpoint: { browseEndpoint: { browseId: 'MPREb_sremmlife' } },
                    }),
                  ],
                  'YTM_SONGS_P2'
                ),
            };
          }
          if (body.params === 'EgWKAQIQAWoKEAkQChADEAUQBA%3D%3D') {
            return {
              ok: true,
              status: 200,
              json: async () =>
                wrapYtmPage1(
                  [
                    makeYtmTrackItem(
                      'wzMrK-aGCug',
                      'No Type (Official Video)',
                      'Rae Sremmurd',
                      '3:18',
                      { text: '1,1 bi visualizações' },
                      'https://i.ytimg.com/vi/wzMrK-aGCug/hq720.jpg'
                    ),
                    makeYtmTrackItem(
                      'bb_vid_0001',
                      'Black Beatles (Official Video)',
                      'Rae Sremmurd',
                      '4:52',
                      { text: '900 mi visualizações' },
                      'https://i.ytimg.com/vi/bb_vid_0001/hq720.jpg'
                    ),
                  ],
                  'YTM_VIDEOS_P2'
                ),
            };
          }
        }

        if (body.query === 'playboi carti ahh yea slowed reverb') {
          if (body.params === 'EgWKAQIIAWoKEAkQChADEAUQBA%3D%3D') {
            return {
              ok: true,
              status: 200,
              json: async () =>
                wrapYtmPage1([
                  makeYtmTrackItem('VeXRNZNfnTk', 'AHH YEA', 'Playboi Carti', '2:01'),
                ]),
            };
          }
          if (body.params === 'EgWKAQIQAWoKEAkQChADEAUQBA%3D%3D') {
            return {
              ok: true,
              status: 200,
              json: async () =>
                wrapYtmPage1([
                  makeYtmTrackItem(
                    'VovS6h8ynmY',
                    'playboi carti - ahh yea (slowed + reverb)',
                    'Slowed Vibes',
                    '2:25',
                    { text: '120 mil visualizações' },
                    'https://i.ytimg.com/vi/VovS6h8ynmY/hq720.jpg'
                  ),
                ]),
            };
          }
        }
      }
      throw new Error(`Unexpected fetch URL in Song-First test: ${urlStr}`);
    };

    // 1. Page 1 with targetCount: 2 -> ATV first, duplicate OMV suppressed, __ytm__: cursor returned
    const page1 = await api.searchTracksPage('No Type Rae Sremmurd', { targetCount: 2 });
    assert.deepStrictEqual(
      page1.tracks.map((t) => t.id),
      ['jH8Yox66CtQ', 'bb_vid_0001']
    );
    assert.strictEqual(page1.tracks[0].album, 'SremmLife');
    assert.strictEqual(
      page1.tracks[0].thumbnailUrl,
      'https://lh3.googleusercontent.com/jH8Yox66CtQ=w544-h544-l90-rj'
    );
    assert.ok(
      typeof page1.continuationToken === 'string' &&
        page1.continuationToken.startsWith('__ytm__:'),
      'Expected __ytm__: continuation cursor'
    );

    // 2. Page 2 ("Load More") advances songsToken then videosToken without duplicates and sends continuation-only payload
    const page2 = await api.searchTracksPage('No Type Rae Sremmurd', {
      targetCount: 5,
      continuationToken: page1.continuationToken,
      excludeIds: new Set(page1.tracks.map((t) => t.id)),
    });
    assert.deepStrictEqual(
      page2.tracks.map((t) => t.id),
      ['atv_song_p2', 'vid_p2_uniq']
    );
    assert.strictEqual(page2.continuationToken, null);

    const contPayloads = capturedYtmPayloads.filter((p) => Boolean(p.continuation));
    assert.strictEqual(contPayloads.length, 2);
    assert.strictEqual('query' in contPayloads[0], false, 'YTM continuation must omit query');
    assert.strictEqual('params' in contPayloads[0], false, 'YTM continuation must omit params');

    // 3. Variant query ("slowed reverb") promotes matching UGC video above original ATV
    const slowedPage = await api.searchTracksPage('playboi carti ahh yea slowed reverb', {
      targetCount: 5,
    });
    assert.deepStrictEqual(
      slowedPage.tracks.map((t) => t.id),
      ['VovS6h8ynmY', 'VeXRNZNfnTk']
    );
  } finally {
    global.fetch = originalFetch;
    api.searchArtists = originalSearchArtists;
  }
});

test('Song-First Direct Link: upgrades official OMV clip to ATV on strict match, and blocks replacement for slowed/live/duration mismatch', async () => {
  const originalFetch = global.fetch;
  const originalGetAudioStream = api.getAudioStream;
  const originalGetRelatedTracks = api.getRelatedTracks;
  const originalSearchArtists = api.searchArtists;

  let ytmSearchCalls = 0;
  let candidateDuration = '3:21';

  const makeAtvResponse = () => ({
    contents: {
      tabbedSearchResultsRenderer: {
        tabs: [
          {
            tabRenderer: {
              content: {
                sectionListRenderer: {
                  contents: [
                    {
                      musicShelfRenderer: {
                        contents: [
                          {
                            musicResponsiveListItemRenderer: {
                              playlistItemData: { videoId: 'jH8Yox66CtQ' },
                              flexColumns: [
                                {
                                  musicResponsiveListItemFlexColumnRenderer: {
                                    text: { runs: [{ text: 'No Type' }] },
                                  },
                                },
                                {
                                  musicResponsiveListItemFlexColumnRenderer: {
                                    text: {
                                      runs: [
                                        {
                                          text: 'Rae Sremmurd',
                                          navigationEndpoint: {
                                            browseEndpoint: { browseId: 'UC_rae' },
                                          },
                                        },
                                        { text: ' • ' },
                                        {
                                          text: 'SremmLife',
                                          navigationEndpoint: {
                                            browseEndpoint: { browseId: 'MPREb_sremmlife' },
                                          },
                                        },
                                        { text: ' • ' },
                                        { text: candidateDuration },
                                      ],
                                    },
                                  },
                                },
                              ],
                              thumbnail: {
                                musicThumbnailRenderer: {
                                  thumbnail: {
                                    thumbnails: [
                                      { url: 'https://lh3.googleusercontent.com/notype=w120-h120-l90-rj' },
                                    ],
                                  },
                                },
                              },
                            },
                          },
                        ],
                      },
                    },
                  ],
                },
              },
            },
          },
        ],
      },
    },
  });

  try {
    api.getRelatedTracks = async () => [];
    api.searchArtists = async () => [];
    global.fetch = async (url) => {
      if (String(url).includes('music.youtube.com/youtubei/v1/search')) {
        ytmSearchCalls += 1;
        return { ok: true, status: 200, json: async () => makeAtvResponse() };
      }
      return { ok: false, status: 404 };
    };

    // 1. Official Music Video (3:18) strictly matches ATV (3:21, diff 3s <= 15s) -> promotes to ATV
    api.getAudioStream = async () => ({
      videoId: 'wzMrK-aGCug',
      title: 'No Type (Official Video)',
      artist: 'Rae Sremmurd',
      duration: 198,
      thumbnailUrl: 'https://i.ytimg.com/vi/wzMrK-aGCug/hq720.jpg',
      streamUrl: 'https://stream.example.com/omv.m4a',
      mimeType: 'audio/mp4',
      format: 'm4a',
      bitrate: 128000,
    });
    const upgraded = await api.searchTracksPage('https://youtu.be/wzMrK-aGCug');
    assert.strictEqual(upgraded.tracks[0].id, 'jH8Yox66CtQ');
    assert.strictEqual(upgraded.tracks[0].title, 'No Type');
    assert.strictEqual(upgraded.tracks[0].artist, 'Rae Sremmurd');
    assert.strictEqual(
      upgraded.tracks[0].thumbnailUrl,
      'https://lh3.googleusercontent.com/notype=w544-h544-l90-rj'
    );

    // 2. Slowed + Reverb link -> must NOT call ATV upgrade, preserves exact videoId
    const callsBeforeSlowed = ytmSearchCalls;
    api.getAudioStream = async () => ({
      videoId: 'VovS6h8ynmY',
      title: 'No Type (Slowed + Reverb)',
      artist: 'Rae Sremmurd',
      duration: 210,
      thumbnailUrl: 'https://i.ytimg.com/vi/VovS6h8ynmY/hq720.jpg',
      streamUrl: 'https://stream.example.com/slowed.m4a',
      mimeType: 'audio/mp4',
      format: 'm4a',
      bitrate: 128000,
    });
    const slowedKept = await api.searchTracksPage('https://youtu.be/VovS6h8ynmY');
    assert.strictEqual(slowedKept.tracks[0].id, 'VovS6h8ynmY');
    assert.strictEqual(ytmSearchCalls, callsBeforeSlowed, 'Must skip ATV search for slowed+reverb link');

    // 3. Live link -> must NOT replace with studio ATV
    api.getAudioStream = async () => ({
      videoId: 'LiveClip001',
      title: 'No Type (Ao Vivo)',
      artist: 'Rae Sremmurd',
      duration: 205,
      thumbnailUrl: 'https://i.ytimg.com/vi/LiveClip001/hq720.jpg',
      streamUrl: 'https://stream.example.com/live.m4a',
      mimeType: 'audio/mp4',
      format: 'm4a',
      bitrate: 128000,
    });
    const liveKept = await api.searchTracksPage('https://youtu.be/LiveClip001');
    assert.strictEqual(liveKept.tracks[0].id, 'LiveClip001');

    // 4. Duration mismatch (> 15s) -> rejects ATV replacement, preserves exact link videoId
    candidateDuration = '4:30'; // 270s vs 198s (diff 72s > 15s)
    api.getAudioStream = async () => ({
      videoId: 'wzMrK-aGCug',
      title: 'No Type (Official Video)',
      artist: 'Rae Sremmurd',
      duration: 198,
      thumbnailUrl: 'https://i.ytimg.com/vi/wzMrK-aGCug/hq720.jpg',
      streamUrl: 'https://stream.example.com/omv.m4a',
      mimeType: 'audio/mp4',
      format: 'm4a',
      bitrate: 128000,
    });
    const mismatchKept = await api.searchTracksPage('https://youtu.be/wzMrK-aGCug');
    assert.strictEqual(mismatchKept.tracks[0].id, 'wzMrK-aGCug');
  } finally {
    global.fetch = originalFetch;
    api.getAudioStream = originalGetAudioStream;
    api.getRelatedTracks = originalGetRelatedTracks;
    api.searchArtists = originalSearchArtists;
  }
});

test('Performer Pre-Cure: searchTracksPage promotes relevant cover videos and cures Content ID artist via oEmbed right on Page 1', async () => {
  const originalFetch = global.fetch;
  const originalSearchArtists = api.searchArtists;
  let oEmbedCalls = 0;

  const wrapYtmPage1 = (items) => ({
    contents: {
      tabbedSearchResultsRenderer: {
        tabs: [
          {
            tabRenderer: {
              content: {
                sectionListRenderer: {
                  contents: [{ musicShelfRenderer: { contents: items } }],
                },
              },
            },
          },
        ],
      },
    },
  });

  const makeItem = (videoId, title, artist, pageType, duration) => ({
    musicResponsiveListItemRenderer: {
      playlistItemData: { videoId },
      flexColumns: [
        { musicResponsiveListItemFlexColumnRenderer: { text: { runs: [{ text: title }] } } },
        {
          musicResponsiveListItemFlexColumnRenderer: {
            text: {
              runs: [
                {
                  text: artist,
                  navigationEndpoint: {
                    browseEndpoint: {
                      browseId: `UC_${artist.replace(/\s+/g, '')}`,
                      browseEndpointContextSupportedConfigs: {
                        browseEndpointContextMusicConfig: { pageType },
                      },
                    },
                  },
                },
                { text: ' • ' },
                { text: duration },
              ],
            },
          },
        },
      ],
    },
  });

  try {
    api.searchArtists = async () => [
      { id: 'UC_JorjaSmith', name: 'Jorja Smith', thumbnailUrl: 'https://lh3.googleusercontent.com/js=w240-h240' },
    ];
    global.fetch = async (url, init) => {
      const urlStr = String(url);
      if (urlStr.includes('youtube.com/oembed')) {
        oEmbedCalls += 1;
        return {
          ok: true,
          status: 200,
          json: async () => ({
            title: 'Jorja Smith - Cry Me A River (Justin Timberlake cover) in the Live Lounge',
            author_name: 'BBC Radio 1',
          }),
        };
      }
      if (urlStr.includes('music.youtube.com/youtubei/v1/search')) {
        const body = JSON.parse(init?.body || '{}');
        if (body.params === 'EgWKAQIIAWoKEAkQChADEAUQBA%3D%3D') {
          return {
            ok: true,
            status: 200,
            json: async () =>
              wrapYtmPage1([
                makeItem('atv_long', 'Cry Me a River', 'Longlivehshawn', 'MUSIC_PAGE_TYPE_ARTIST', '3:07'),
                makeItem('atv_leah', 'Cry me a River', 'Leah Crane', 'MUSIC_PAGE_TYPE_ARTIST', '3:44'),
                makeItem('atv_fine', 'Fine Lines', 'Jorja Smith', 'MUSIC_PAGE_TYPE_ARTIST', '3:36'),
              ]),
          };
        }
        if (body.params === 'EgWKAQIQAWoKEAkQChADEAUQBA%3D%3D') {
          return {
            ok: true,
            status: 200,
            json: async () =>
              wrapYtmPage1([
                makeItem('-7s5pAQw9-g', 'Cry Me a River', 'Justin Timberlake', 'MUSIC_PAGE_TYPE_ARTIST', '3:38'),
                makeItem('0eVySESfTvw', 'Jorja Smith - Cry Me A River (Visual)', 'MASSHENDRIX', 'MUSIC_PAGE_TYPE_USER_CHANNEL', '3:19'),
              ]),
          };
        }
      }
      return { ok: false, status: 404 };
    };

    const page = await api.searchTracksPage('jorja smith cry me a river', { targetCount: 10 });
    assert.strictEqual(page.tracks[0].id, '-7s5pAQw9-g');
    assert.strictEqual(
      page.tracks[0].artist,
      'Jorja Smith',
      'Content ID cover video must be cured to "Jorja Smith" right on Page 1 via oEmbed'
    );
    assert.strictEqual(page.tracks[1].id, '0eVySESfTvw');
    assert.strictEqual(
      page.tracks[1].artist,
      'Jorja Smith',
      'User-channel fan upload must be cured to "Jorja Smith" right on Page 1'
    );
    assert.strictEqual(oEmbedCalls, 1, 'Must only call oEmbed for the Content ID mismatch candidate');

    // Normal Song-First query (ATV at #1) must make ZERO oEmbed calls even if a mismatched video sits at #2
    const callsBeforeNormal = oEmbedCalls;
    const normalPage = await api.searchTracksPage('cry me a river', { targetCount: 10 });
    assert.strictEqual(normalPage.tracks[0].id, 'atv_long');
    assert.strictEqual(
      oEmbedCalls,
      callsBeforeNormal,
      'Must never call oEmbed when an ATV song is already at #1 (normal Song-First query)'
    );
  } finally {
    global.fetch = originalFetch;
    api.searchArtists = originalSearchArtists;
  }
});

test('Title Pre-Cure & Relative Lead: searchTracksPage promotes COLORS video to #0, cures Content ID title via oEmbed on Page 1, and skips oEmbed for Song-First studio queries', async () => {
  const originalFetch = global.fetch;
  const originalSearchArtists = api.searchArtists;
  let oEmbedCalls = 0;

  const wrapYtmPage1 = (items) => ({
    contents: {
      tabbedSearchResultsRenderer: {
        tabs: [
          {
            tabRenderer: {
              content: {
                sectionListRenderer: {
                  contents: [{ musicShelfRenderer: { contents: items } }],
                },
              },
            },
          },
        ],
      },
    },
  });

  const makeItem = (videoId, title, artist, duration) => ({
    musicResponsiveListItemRenderer: {
      playlistItemData: { videoId },
      flexColumns: [
        { musicResponsiveListItemFlexColumnRenderer: { text: { runs: [{ text: title }] } } },
        {
          musicResponsiveListItemFlexColumnRenderer: {
            text: {
              runs: [
                {
                  text: artist,
                  navigationEndpoint: {
                    browseEndpoint: {
                      browseId: `UC_${artist.replace(/\s+/g, '')}`,
                      browseEndpointContextSupportedConfigs: {
                        browseEndpointContextMusicConfig: { pageType: 'MUSIC_PAGE_TYPE_ARTIST' },
                      },
                    },
                  },
                },
                { text: ' • ' },
                { text: duration },
              ],
            },
          },
        },
      ],
    },
  });

  try {
    api.searchArtists = async () => [
      { id: 'UC_JorjaSmith', name: 'Jorja Smith', thumbnailUrl: 'https://lh3.googleusercontent.com/js=w240-h240' },
    ];
    global.fetch = async (url, init) => {
      const urlStr = String(url);
      if (urlStr.includes('youtube.com/oembed')) {
        oEmbedCalls += 1;
        return {
          ok: true,
          status: 200,
          json: async () => ({
            title: 'Jorja Smith - Blue Lights | A COLORS SHOW',
            author_name: 'COLORS',
          }),
        };
      }
      if (urlStr.includes('music.youtube.com/youtubei/v1/search')) {
        const body = JSON.parse(init?.body || '{}');
        if (body.query === 'Blue Lights Jorja Smith') {
          if (body.params === 'EgWKAQIIAWoKEAkQChADEAUQBA%3D%3D') {
            return {
              ok: true,
              status: 200,
              json: async () =>
                wrapYtmPage1([makeItem('atv_blue_lights', 'Blue Lights', 'Jorja Smith', '4:11')]),
            };
          }
          if (body.params === 'EgWKAQIQAWoKEAkQChADEAUQBA%3D%3D') {
            return {
              ok: true,
              status: 200,
              json: async () =>
                wrapYtmPage1([makeItem('fYwRsJAPfec', 'Blue Lights (part. Dosseh)', 'Jorja Smith', '3:39')]),
            };
          }
        }
        if (body.params === 'EgWKAQIIAWoKEAkQChADEAUQBA%3D%3D') {
          return {
            ok: true,
            status: 200,
            json: async () =>
              wrapYtmPage1([
                makeItem('atv_light', 'Light', 'Blue Light', '3:20'),
                makeItem('atv_one', 'The One (High Contrast Remix)', 'Jorja Smith', '3:40'),
                makeItem('atv_try', 'Try Me', 'Jorja Smith', '3:30'),
              ]),
          };
        }
        if (body.params === 'EgWKAQIQAWoKEAkQChADEAUQBA%3D%3D') {
          return {
            ok: true,
            status: 200,
            json: async () =>
              wrapYtmPage1([
                makeItem('fYwRsJAPfec', 'Blue Lights (part. Dosseh)', 'Jorja Smith', '3:39'),
              ]),
          };
        }
      }
      return { ok: false, status: 404 };
    };

    const colorsPage = await api.searchTracksPage('Jorja Smith - Blue Lights | A COLORS SHOW', {
      targetCount: 10,
    });
    assert.strictEqual(colorsPage.tracks[0].id, 'fYwRsJAPfec');
    assert.strictEqual(
      colorsPage.tracks[0].title,
      'Blue Lights | A COLORS SHOW',
      'Must cure Content ID masked title via oEmbed right on Page 1'
    );
    assert.strictEqual(colorsPage.tracks[0].artist, 'Jorja Smith');
    assert.strictEqual(oEmbedCalls, 1);

    // Song-First studio query must keep ATV at #0 and make 0 oEmbed calls
    const callsBeforeStudio = oEmbedCalls;
    const studioPage = await api.searchTracksPage('Blue Lights Jorja Smith', { targetCount: 10 });
    assert.strictEqual(studioPage.tracks[0].id, 'atv_blue_lights');
    assert.strictEqual(oEmbedCalls, callsBeforeStudio, 'Song-First query must make 0 oEmbed calls');
  } finally {
    global.fetch = originalFetch;
    api.searchArtists = originalSearchArtists;
  }
});

test('Direct Link Regression: parses https://youtu.be/d-JBBNg8YKs?is=... (and variants) and resolves lightweight metadata without touching Invidious', async () => {
  const originalFetch = global.fetch;
  const variants = [
    'https://youtu.be/d-JBBNg8YKs?is=ayS0lW71fjrW-wSr',
    'https://youtu.be/d-JBBNg8YKs?si=ayS0lW71fjrW-wSr',
    'https://youtu.be/d-JBBNg8YKs?feature=share',
    'https://music.youtube.com/watch?v=d-JBBNg8YKs&si=abc',
    'https://m.youtube.com/watch?v=d-JBBNg8YKs&feature=share',
    'https://m.youtube.com/shorts/d-JBBNg8YKs?feature=share',
    'youtu.be/d-JBBNg8YKs?is=ayS0lW71fjrW-wSr',
    'music.youtube.com/watch?v=d-JBBNg8YKs',
  ];

  for (const url of variants) {
    assert.strictEqual(
      provider.extractDirectMediaId(url),
      'd-JBBNg8YKs',
      `Failed to extract direct media ID from: ${url}`
    );
  }

  const fetchedUrls = [];
  let includeStreamingData = false;

  try {
    global.fetch = async (url, init) => {
      const urlStr = String(url);
      fetchedUrls.push(urlStr);

      if (urlStr.includes('/youtubei/v1/visitor_id')) {
        return {
          ok: true,
          status: 200,
          json: async () => ({ responseContext: { visitorData: 'vis_direct_1' } }),
        };
      }
      if (urlStr.includes('/youtubei/v1/player')) {
        return {
          ok: true,
          status: 200,
          json: async () => ({
            playabilityStatus: { status: 'OK' },
            videoDetails: {
              videoId: 'd-JBBNg8YKs',
              title: 'Nights',
              author: 'Frank Ocean - Topic',
              lengthSeconds: '307',
              shortDescription:
                'Provided to YouTube by Boys Don\'t Cry\n\nNights · Frank Ocean\n\nBlonde',
            },
            ...(includeStreamingData
              ? {
                  streamingData: {
                    adaptiveFormats: [
                      {
                        itag: 140,
                        url: 'https://rr1---sn.googlevideo.com/videoplayback?id=d-JBBNg8YKs',
                        mimeType: 'audio/mp4; codecs="mp4a.40.2"',
                        bitrate: 131072,
                      },
                    ],
                  },
                }
              : {}),
          }),
        };
      }
      if (urlStr.includes('/youtubei/v1/next')) {
        return {
          ok: true,
          status: 200,
          json: async () => ({
            contents: {
              singleColumnMusicWatchNextResultsRenderer: {
                tabbedRenderer: {
                  watchNextTabbedResultsRenderer: {
                    tabs: [
                      {
                        tabRenderer: {
                          content: {
                            musicQueueRenderer: {
                              content: {
                                playlistPanelRenderer: {
                                  contents: [
                                    {
                                      playlistPanelVideoRenderer: {
                                        videoId: 'd-JBBNg8YKs',
                                        title: { runs: [{ text: 'Nights' }] },
                                        shortBylineText: { runs: [{ text: 'Frank Ocean' }] },
                                        lengthText: { runs: [{ text: '5:07' }] },
                                      },
                                    },
                                    {
                                      playlistPanelVideoRenderer: {
                                        videoId: 'rel_blonde_1',
                                        title: { runs: [{ text: 'Pink + White' }] },
                                        shortBylineText: { runs: [{ text: 'Frank Ocean' }] },
                                        lengthText: { runs: [{ text: '3:04' }] },
                                      },
                                    },
                                    {
                                      playlistPanelVideoRenderer: {
                                        videoId: 'rel_blonde_2',
                                        title: { runs: [{ text: 'Self Control' }] },
                                        shortBylineText: { runs: [{ text: 'Frank Ocean' }] },
                                        lengthText: { runs: [{ text: '4:09' }] },
                                      },
                                    },
                                  ],
                                },
                              },
                            },
                          },
                        },
                      },
                    ],
                  },
                },
              },
            },
          }),
        };
      }
      if (urlStr.includes('music.youtube.com/youtubei/v1/search')) {
        const body = JSON.parse(init?.body || '{}');
        // Artist search returns Frank Ocean; songs ATV search returns empty so exact ID stays
        if (body.params === 'EgWKAQIgAWoKEAkQChADEAUQBA%3D%3D') {
          return {
            ok: true,
            status: 200,
            json: async () => ({
              contents: {
                tabbedSearchResultsRenderer: {
                  tabs: [
                    {
                      tabRenderer: {
                        content: {
                          sectionListRenderer: {
                            contents: [
                              {
                                musicShelfRenderer: {
                                  contents: [
                                    {
                                      musicResponsiveListItemRenderer: {
                                        navigationEndpoint: {
                                          browseEndpoint: { browseId: 'UCfrankocean' },
                                        },
                                        flexColumns: [
                                          {
                                            musicResponsiveListItemFlexColumnRenderer: {
                                              text: { runs: [{ text: 'Frank Ocean' }] },
                                            },
                                          },
                                          {
                                            musicResponsiveListItemFlexColumnRenderer: {
                                              text: { runs: [{ text: 'Artista' }] },
                                            },
                                          },
                                        ],
                                      },
                                    },
                                  ],
                                },
                              },
                            ],
                          },
                        },
                      },
                    },
                  ],
                },
              },
            }),
          };
        }
        return { ok: true, status: 200, json: async () => ({}) };
      }
      if (urlStr.includes('/youtubei/v1/browse')) {
        return { ok: true, status: 200, json: async () => ({}) };
      }
      throw new Error(`Unexpected URL in direct-link test: ${urlStr}`);
    };

    // 1. Even when /player omits streamingData, direct link still resolves exact metadata without touching Invidious
    const directProvider = provider.createDefaultMediaProvider();
    const page = await directProvider.searchTracksPage(
      'https://youtu.be/d-JBBNg8YKs?is=ayS0lW71fjrW-wSr',
      { targetCount: 30 }
    );
    assert.strictEqual(page.tracks[0].id, 'd-JBBNg8YKs');
    assert.strictEqual(page.tracks[0].title, 'Nights');
    assert.strictEqual(page.tracks[0].artist, 'Frank Ocean');
    assert.strictEqual(page.tracks[0].duration, 307);
    assert.strictEqual(page.tracks[0].formattedDuration, '5:07');
    assert.strictEqual(page.tracks[0].thumbnailUrl, 'https://i.ytimg.com/vi/d-JBBNg8YKs/hqdefault.jpg');
    assert.deepStrictEqual(
      page.tracks.slice(1).map((t) => t.id),
      ['rel_blonde_1', 'rel_blonde_2']
    );
    assert.strictEqual(page.artists[0].id, 'UCfrankocean');
    assert.strictEqual(page.continuationToken, null);
    assert.strictEqual(
      fetchedUrls.some((u) => u.includes('invidious') || u.includes('inv.nadeko')),
      false,
      'Direct link metadata resolution must never enter slow Invidious fallback loop'
    );

    // 2. When /player includes streamingData, streamCache is warmed for instant playback
    includeStreamingData = true;
    const warmProvider = provider.createDefaultMediaProvider();
    await warmProvider.searchTracksPage('https://youtu.be/d-JBBNg8YKs?is=ayS0lW71fjrW-wSr', {
      targetCount: 30,
    });
    const callsAfterSearch = fetchedUrls.length;
    const cachedStream = await warmProvider.getAudioStream('d-JBBNg8YKs');
    assert.strictEqual(cachedStream.videoId, 'd-JBBNg8YKs');
    assert.strictEqual(
      fetchedUrls.length,
      callsAfterSearch,
      'getAudioStream after direct-link /player hit should reuse warmed stream cache'
    );
  } finally {
    global.fetch = originalFetch;
  }
});

test('Direct Link Budget: hanging related tracks, artists, and ATV degrade gracefully and return exact track well below 15s RPC timeout', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'] });
  const originalFetch = global.fetch;
  let abortedCount = 0;

  const hangingFetch = (_url, init) =>
    new Promise((_resolve, reject) => {
      init?.signal?.addEventListener('abort', () => {
        abortedCount += 1;
        const err = new Error('Aborted');
        err.name = 'AbortError';
        reject(err);
      });
    });

  try {
    global.fetch = (url, init) => {
      const urlStr = String(url);
      if (urlStr.includes('/youtubei/v1/visitor_id')) {
        return Promise.resolve({
          ok: true,
          status: 200,
          json: async () => ({ responseContext: { visitorData: 'vis_fast' } }),
        });
      }
      if (urlStr.includes('/youtubei/v1/player')) {
        return Promise.resolve({
          ok: true,
          status: 200,
          json: async () => ({
            playabilityStatus: { status: 'OK' },
            videoDetails: {
              videoId: 'd-JBBNg8YKs',
              title: 'Direct Song',
              author: 'Direct Artist',
              lengthSeconds: '215',
            },
          }),
        });
      }
      // ATV search, /next related tracks, artist search, and /browse all hang forever until aborted
      return hangingFetch(url, init);
    };

    const directProvider = provider.createDefaultMediaProvider();
    const startedAt = Date.now();
    let settled = false;
    let resolvedPage = null;

    const searchPromise = directProvider
      .searchTracksPage('https://youtu.be/d-JBBNg8YKs?is=ayS0lW71fjrW-wSr', { targetCount: 30 })
      .then((res) => {
        settled = true;
        resolvedPage = res;
      });

    // Advance virtual clock in 250ms steps up to 11s (still far below 15s host RPC timeout)
    for (let elapsed = 0; elapsed < 11_000 && !settled; elapsed += 250) {
      t.mock.timers.tick(250);
      await new Promise((r) => setImmediate(r));
    }

    await searchPromise;
    const totalElapsedMs = Date.now() - startedAt;

    assert.ok(settled, 'searchTracksPage must resolve before 11s even when enrichment hangs');
    assert.ok(
      totalElapsedMs <= 10_000,
      `Expected resolution <= 10000ms (below 15000ms RPC timeout), took ${totalElapsedMs}ms`
    );
    assert.ok(abortedCount >= 2, `Expected hanging fetches to be aborted via AbortSignal, got ${abortedCount}`);
    assert.strictEqual(resolvedPage.tracks.length, 1);
    assert.strictEqual(resolvedPage.tracks[0].id, 'd-JBBNg8YKs');
    assert.strictEqual(resolvedPage.tracks[0].title, 'Direct Song');
    assert.strictEqual(resolvedPage.tracks[0].artist, 'Direct Artist');
    assert.strictEqual(resolvedPage.tracks[0].duration, 215);
    assert.strictEqual(resolvedPage.tracks[0].formattedDuration, '3:35');
    assert.deepStrictEqual(resolvedPage.artists, []);
    assert.strictEqual(resolvedPage.continuationToken, null);
  } finally {
    t.mock.timers.reset();
    global.fetch = originalFetch;
  }
});

test('Direct Link Fallback: slow/failing primary metadata falls back to parallel oEmbed + YTM /next within budget and reuses prefetched related tracks', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'] });
  const originalFetch = global.fetch;

  const hangingFetch = (_url, init) =>
    new Promise((_resolve, reject) => {
      init?.signal?.addEventListener('abort', () => {
        const err = new Error('Aborted');
        err.name = 'AbortError';
        reject(err);
      });
    });

  try {
    // Scenario A: visitor_id hangs -> aborts quickly -> parallel oEmbed + /next succeeds & reuses related tracks
    let visitorAborted = false;
    let nextCalls = 0;
    let invidiousCalls = 0;

    global.fetch = (url, init) => {
      const urlStr = String(url);
      if (urlStr.includes('invidious') || urlStr.includes('inv.nadeko')) {
        invidiousCalls += 1;
        return hangingFetch(url, init);
      }
      if (urlStr.includes('/youtubei/v1/visitor_id')) {
        return new Promise((_resolve, reject) => {
          init?.signal?.addEventListener('abort', () => {
            visitorAborted = true;
            const err = new Error('Aborted');
            err.name = 'AbortError';
            reject(err);
          });
        });
      }
      if (urlStr.includes('youtube.com/oembed')) {
        return Promise.resolve({
          ok: true,
          status: 200,
          json: async () => ({
            title: 'Fallback Artist - Direct Fallback Song',
            author_name: 'Fallback Artist',
          }),
        });
      }
      if (urlStr.includes('music.youtube.com/youtubei/v1/next')) {
        nextCalls += 1;
        return Promise.resolve({
          ok: true,
          status: 200,
          json: async () => ({
            contents: {
              singleColumnMusicWatchNextResultsRenderer: {
                tabbedRenderer: {
                  watchNextTabbedResultsRenderer: {
                    tabs: [
                      {
                        tabRenderer: {
                          content: {
                            musicQueueRenderer: {
                              content: {
                                playlistPanelRenderer: {
                                  contents: [
                                    {
                                      playlistPanelVideoRenderer: {
                                        videoId: 'd-JBBNg8YKs',
                                        title: { runs: [{ text: 'Direct Fallback Song' }] },
                                        shortBylineText: { runs: [{ text: 'Fallback Artist' }] },
                                        lengthText: { runs: [{ text: '3:42' }] },
                                      },
                                    },
                                    {
                                      playlistPanelVideoRenderer: {
                                        videoId: 'prefetched_rel_1',
                                        title: { runs: [{ text: 'Related One' }] },
                                        shortBylineText: { runs: [{ text: 'Fallback Artist' }] },
                                        lengthText: { runs: [{ text: '3:10' }] },
                                      },
                                    },
                                  ],
                                },
                              },
                            },
                          },
                        },
                      },
                    ],
                  },
                },
              },
            },
          }),
        });
      }
      if (urlStr.includes('music.youtube.com/youtubei/v1/search')) {
        return Promise.resolve({ ok: true, status: 200, json: async () => ({}) });
      }
      return Promise.resolve({ ok: false, status: 404 });
    };

    const providerA = provider.createDefaultMediaProvider();
    const startA = Date.now();
    let settledA = false;
    let pageA = null;
    const promiseA = providerA
      .searchTracksPage('https://youtu.be/d-JBBNg8YKs?is=ayS0lW71fjrW-wSr', { targetCount: 30 })
      .then((res) => {
        settledA = true;
        pageA = res;
      });

    for (let elapsed = 0; elapsed < 6_000 && !settledA; elapsed += 200) {
      t.mock.timers.tick(200);
      await new Promise((r) => setImmediate(r));
    }
    await promiseA;
    const elapsedA = Date.now() - startA;

    assert.strictEqual(visitorAborted, true, 'Hung visitor_id must be aborted quickly');
    assert.strictEqual(invidiousCalls, 0, 'Must never fall back to slow Invidious instances');
    assert.strictEqual(nextCalls, 1, 'Must reuse prefetched /next related tracks without calling /next twice');
    assert.ok(elapsedA <= 2_000, `Expected fast fallback <= 2000ms, took ${elapsedA}ms`);
    assert.strictEqual(pageA.tracks[0].id, 'd-JBBNg8YKs');
    assert.strictEqual(pageA.tracks[0].duration, 222);
    assert.strictEqual(pageA.tracks[0].formattedDuration, '3:42');
    assert.strictEqual(pageA.tracks[0].artist, 'Fallback Artist');
    assert.strictEqual(pageA.tracks[1].id, 'prefetched_rel_1');
    assert.strictEqual(pageA.continuationToken, null);

    // Scenario B: primary /player returns HTTP 503 AND /next + /search hang; oEmbed alone still returns exact track <= 10s
    global.fetch = (url, init) => {
      const urlStr = String(url);
      if (urlStr.includes('/youtubei/v1/visitor_id') || urlStr.includes('/youtubei/v1/player')) {
        return Promise.resolve({ ok: false, status: 503 });
      }
      if (urlStr.includes('youtube.com/oembed')) {
        return Promise.resolve({
          ok: true,
          status: 200,
          json: async () => ({
            title: 'Solo Track',
            author_name: 'Solo Artist',
          }),
        });
      }
      return hangingFetch(url, init);
    };

    const providerB = provider.createDefaultMediaProvider();
    const startB = Date.now();
    let settledB = false;
    let pageB = null;
    const promiseB = providerB
      .searchTracksPage('https://youtu.be/d-JBBNg8YKs?is=ayS0lW71fjrW-wSr', { targetCount: 30 })
      .then((res) => {
        settledB = true;
        pageB = res;
      });

    for (let elapsed = 0; elapsed < 11_000 && !settledB; elapsed += 250) {
      t.mock.timers.tick(250);
      await new Promise((r) => setImmediate(r));
    }
    await promiseB;
    const elapsedB = Date.now() - startB;

    assert.ok(settledB);
    assert.ok(elapsedB <= 10_000, `Expected oEmbed-only fallback <= 10000ms, took ${elapsedB}ms`);
    assert.strictEqual(pageB.tracks.length, 1);
    assert.strictEqual(pageB.tracks[0].id, 'd-JBBNg8YKs');
    assert.strictEqual(pageB.tracks[0].title, 'Solo Track');
    assert.strictEqual(pageB.tracks[0].artist, 'Solo Artist');
    assert.deepStrictEqual(pageB.artists, []);
    assert.strictEqual(pageB.continuationToken, null);

    // Scenario C: all metadata sources return 404 -> fails fast with neutral error message
    global.fetch = () => Promise.resolve({ ok: false, status: 404 });
    const providerC = provider.createDefaultMediaProvider();
    await assert.rejects(
      () => providerC.searchTracksPage('https://youtu.be/00000000000', { targetCount: 30 }),
      (err) => {
        assert.ok(err instanceof Error);
        assert.strictEqual(/youtube/i.test(err.message), false);
        assert.ok(err.message.includes('música'));
        return true;
      }
    );
  } finally {
    t.mock.timers.reset();
    global.fetch = originalFetch;
  }
});

test('Fast searchTracks: performs a single YTM songs request (capped at 15) with zero artist search, browse, oEmbed, or hop-2 pagination', async () => {
  const originalFetch = global.fetch;
  const { createDefaultMediaProvider } = require('../src/index');
  const { YTM_SONGS_SEARCH_PARAMS } = require('../src/infra/innerTubeClient');

  const makeYtmSongItem = (idx) => ({
    musicResponsiveListItemRenderer: {
      playlistItemData: { videoId: `songId_${String(idx).padStart(4, '0')}` },
      flexColumns: [
        {
          musicResponsiveListItemFlexColumnRenderer: {
            text: { runs: [{ text: `Fast Song ${idx}` }] },
          },
        },
        {
          musicResponsiveListItemFlexColumnRenderer: {
            text: {
              runs: [
                {
                  text: `Artist ${idx}`,
                  navigationEndpoint: {
                    browseEndpoint: {
                      browseId: `UC_art_${idx}`,
                      browseEndpointContextSupportedConfigs: {
                        browseEndpointContextMusicConfig: { pageType: 'MUSIC_PAGE_TYPE_ARTIST' },
                      },
                    },
                  },
                },
                { text: ' • ' },
                { text: '3:15' },
              ],
            },
          },
        },
      ],
      thumbnail: {
        musicThumbnailRenderer: {
          thumbnail: {
            thumbnails: [{ url: `https://lh3.googleusercontent.com/s${idx}=w120-h120-l90-rj` }],
          },
        },
      },
    },
  });

  const calls = [];
  try {
    global.fetch = async (url, init) => {
      const urlStr = String(url);
      const body = init?.body ? JSON.parse(init.body) : null;
      calls.push({ url: urlStr, params: body?.params, continuation: body?.continuation });

      if (urlStr.includes('music.youtube.com/youtubei/v1/search') && body?.params === YTM_SONGS_SEARCH_PARAMS) {
        return {
          ok: true,
          status: 200,
          json: async () => ({
            contents: {
              tabbedSearchResultsRenderer: {
                tabs: [
                  {
                    tabRenderer: {
                      content: {
                        sectionListRenderer: {
                          contents: [
                            {
                              musicShelfRenderer: {
                                continuations: [
                                  { nextContinuationData: { continuation: 'SHOULD_NOT_PAGINATE_HOP2' } },
                                ],
                                contents: Array.from({ length: 20 }, (_, i) => makeYtmSongItem(i + 1)),
                              },
                            },
                          ],
                        },
                      },
                    },
                  },
                ],
              },
            },
          }),
        };
      }
      throw new Error(`Unexpected extra fetch in fast searchTracks: ${urlStr}`);
    };

    const p = createDefaultMediaProvider();
    const tracks = await p.searchTracks('Cafune Perspective');

    assert.strictEqual(calls.length, 1, 'Must make exactly 1 HTTP request when YTM songs returns >= 3 tracks');
    assert.strictEqual(calls[0].params, YTM_SONGS_SEARCH_PARAMS);
    assert.strictEqual(calls[0].continuation, undefined);
    assert.strictEqual(tracks.length, 15, 'Must cap fast searchTracks results at 15');
    assert.strictEqual(tracks[0].id, 'songId_0001');
    assert.strictEqual(tracks[0].title, 'Fast Song 1');
  } finally {
    global.fetch = originalFetch;
  }
});

test('Fast searchTracks Fallback: falls back to YTM videos when songs < 3, and to InnerTube search when YTM returns empty', async () => {
  const originalFetch = global.fetch;
  const { createDefaultMediaProvider } = require('../src/index');
  const {
    YTM_SONGS_SEARCH_PARAMS,
    YTM_VIDEOS_SEARCH_PARAMS,
  } = require('../src/infra/innerTubeClient');

  const makeYtmItem = (id, title, artist) => ({
    musicResponsiveListItemRenderer: {
      playlistItemData: { videoId: id },
      flexColumns: [
        { musicResponsiveListItemFlexColumnRenderer: { text: { runs: [{ text: title }] } } },
        {
          musicResponsiveListItemFlexColumnRenderer: {
            text: { runs: [{ text: artist }, { text: ' • ' }, { text: '3:20' }] },
          },
        },
      ],
    },
  });

  try {
    // Case A: YTM songs returns 1 low-coverage item (< 3) -> queries YTM videos once, no artist/browse/InnerTube calls
    const callsA = [];
    global.fetch = async (url, init) => {
      const urlStr = String(url);
      const body = init?.body ? JSON.parse(init.body) : null;
      callsA.push({ url: urlStr, params: body?.params });

      if (urlStr.includes('music.youtube.com/youtubei/v1/search')) {
        const items =
          body?.params === YTM_SONGS_SEARCH_PARAMS
            ? [makeYtmItem('song_only_1', 'Other Song', 'Indie Band')]
            : [makeYtmItem('vid_extra_1', 'Another Song (Session)', 'Indie Band')];
        return {
          ok: true,
          status: 200,
          json: async () => ({
            contents: {
              tabbedSearchResultsRenderer: {
                tabs: [
                  {
                    tabRenderer: {
                      content: {
                        sectionListRenderer: {
                          contents: [{ musicShelfRenderer: { contents: items } }],
                        },
                      },
                    },
                  },
                ],
              },
            },
          }),
        };
      }
      throw new Error(`Unexpected fetch in Case A: ${urlStr}`);
    };

    const pA = createDefaultMediaProvider();
    const resA = await pA.searchTracks('Indie Band Rare Track');
    assert.strictEqual(callsA.length, 2);
    assert.deepStrictEqual(
      callsA.map((c) => c.params),
      [YTM_SONGS_SEARCH_PARAMS, YTM_VIDEOS_SEARCH_PARAMS]
    );
    assert.deepStrictEqual(
      resA.map((t) => t.id),
      ['song_only_1', 'vid_extra_1']
    );

    // Case B: YTM songs & videos return empty -> falls back cleanly to InnerTube search (no Invidious)
    const callsB = [];
    global.fetch = async (url) => {
      const urlStr = String(url);
      callsB.push(urlStr);

      if (urlStr.includes('music.youtube.com/youtubei/v1/search')) {
        return { ok: true, status: 200, json: async () => ({ contents: {} }) };
      }
      if (urlStr.includes('www.youtube.com/youtubei/v1/visitor_id')) {
        return {
          ok: true,
          status: 200,
          json: async () => ({ responseContext: { visitorData: 'vis_test_123' } }),
        };
      }
      if (urlStr.includes('www.youtube.com/youtubei/v1/search')) {
        return {
          ok: true,
          status: 200,
          json: async () => ({
            contents: {
              sectionListRenderer: {
                contents: [
                  {
                    itemSectionRenderer: {
                      contents: [
                        {
                          videoRenderer: {
                            videoId: 'it_track_01',
                            title: { runs: [{ text: 'Fallback InnerTube Track' }] },
                            ownerText: { runs: [{ text: 'Fallback Artist' }] },
                            lengthText: { simpleText: '3:45' },
                          },
                        },
                      ],
                    },
                  },
                ],
              },
            },
          }),
        };
      }
      throw new Error(`Unexpected fallback fetch in Case B: ${urlStr}`);
    };

    const pB = createDefaultMediaProvider();
    const resB = await pB.searchTracks('Obscure Query');
    assert.strictEqual(resB.length, 1);
    assert.strictEqual(resB[0].id, 'it_track_01');
    assert.ok(!callsB.some((u) => u.includes('invidious') || u.includes('nadeko')));
  } finally {
    global.fetch = originalFetch;
  }
});

test('HTTP 429 Propagation: searchTracks and searchTracksPage propagate HTTP 429 immediately without cascading to InnerTube or Invidious', async () => {
  const originalFetch = global.fetch;
  const { createDefaultMediaProvider } = require('../src/index');

  try {
    // 1. searchTracks on HTTP 429 -> 1 request only, rejects with HTTP 429
    const callsFast = [];
    global.fetch = async (url) => {
      const urlStr = String(url);
      callsFast.push(urlStr);
      if (urlStr.includes('music.youtube.com/youtubei/v1/search')) {
        return { ok: false, status: 429 };
      }
      throw new Error(`Must NOT cascade to ${urlStr} on HTTP 429`);
    };

    const p1 = createDefaultMediaProvider();
    await assert.rejects(
      () => p1.searchTracks('Cafune Perspective'),
      (err) => {
        assert.ok(err instanceof Error);
        assert.match(err.message, /HTTP 429/);
        return true;
      }
    );
    assert.strictEqual(callsFast.length, 1, 'searchTracks must stop immediately on HTTP 429');

    // 2. searchTracksPage on HTTP 429 -> rejects with HTTP 429 without touching www.youtube.com or Invidious
    const callsPage = [];
    global.fetch = async (url) => {
      const urlStr = String(url);
      callsPage.push(urlStr);
      if (urlStr.includes('music.youtube.com/youtubei/v1/search')) {
        return { ok: false, status: 429 };
      }
      throw new Error(`Must NOT cascade to ${urlStr} on HTTP 429`);
    };

    const p2 = createDefaultMediaProvider();
    await assert.rejects(
      () => p2.searchTracksPage('Cafune Perspective'),
      (err) => {
        assert.ok(err instanceof Error);
        assert.match(err.message, /HTTP 429/);
        return true;
      }
    );
    assert.ok(
      callsPage.every((u) => u.includes('music.youtube.com/youtubei/v1/search')),
      'searchTracksPage must NOT cascade to www.youtube.com/youtubei/v1/search or Invidious on HTTP 429'
    );
  } finally {
    global.fetch = originalFetch;
  }
});

test('Fast searchTracks Empty Results: returns [] without Invidious or MediaProviderUnavailableError on HTTP 200 empty, caps InnerTube to 1 page, and still falls back on total outage', async () => {
  const originalFetch = global.fetch;
  const { createDefaultMediaProvider } = require('../src/index');
  const { MediaProviderUnavailableError } = require('../src/contract/mediaProvider');

  try {
    // 1. YTM + InnerTube both respond HTTP 200 with 0 tracks (even with InnerTube continuation) -> returns [] with 1 InnerTube page and 0 Invidious calls
    const callsEmpty = [];
    global.fetch = async (url) => {
      const urlStr = String(url);
      callsEmpty.push(urlStr);

      if (urlStr.includes('music.youtube.com/youtubei/v1/search')) {
        return { ok: true, status: 200, json: async () => ({ contents: {} }) };
      }
      if (urlStr.includes('www.youtube.com/youtubei/v1/visitor_id')) {
        return {
          ok: true,
          status: 200,
          json: async () => ({ responseContext: { visitorData: 'vis_empty_1' } }),
        };
      }
      if (urlStr.includes('www.youtube.com/youtubei/v1/search')) {
        return {
          ok: true,
          status: 200,
          json: async () => ({
            contents: {
              sectionListRenderer: {
                contents: [
                  {
                    itemSectionRenderer: {
                      contents: [],
                      continuations: [{ nextContinuationData: { continuation: 'SHOULD_NOT_FETCH_PAGE_2' } }],
                    },
                  },
                ],
              },
            },
          }),
        };
      }
      throw new Error(`Must NOT cascade to ${urlStr} when primary returned HTTP 200 empty`);
    };

    const p1 = createDefaultMediaProvider();
    const emptyRes = await p1.searchTracks('Nonexistent Song XYZ 99999');
    assert.deepStrictEqual(emptyRes, []);
    assert.strictEqual(
      callsEmpty.filter((u) => u.includes('www.youtube.com/youtubei/v1/search')).length,
      1,
      'searchTracks InnerTube fallback must be capped at 1 page'
    );
    assert.strictEqual(
      callsEmpty.some((u) => u.includes('invidious') || u.includes('nadeko')),
      false,
      'Must never call Invidious when YTM/InnerTube responded HTTP 200 empty'
    );

    // 2. YTM responds HTTP 200 empty and InnerTube fails 503 -> still returns [] without touching Invidious
    const callsYtmOk = [];
    global.fetch = async (url) => {
      const urlStr = String(url);
      callsYtmOk.push(urlStr);
      if (urlStr.includes('music.youtube.com/youtubei/v1/search')) {
        return { ok: true, status: 200, json: async () => ({ contents: {} }) };
      }
      if (urlStr.includes('www.youtube.com/youtubei/v1/')) {
        return { ok: false, status: 503, statusText: 'Unavailable' };
      }
      throw new Error(`Must NOT call Invidious (${urlStr}) when YTM responded HTTP 200`);
    };

    const p2 = createDefaultMediaProvider();
    const ytmOkRes = await p2.searchTracks('Another Missing Song 12345');
    assert.deepStrictEqual(ytmOkRes, []);
    assert.strictEqual(
      callsYtmOk.some((u) => u.includes('invidious') || u.includes('nadeko')),
      false
    );

    // 3. Total outage (both YTM and InnerTube fail 503) -> falls back to Invidious (1 page max)
    const callsOutage = [];
    global.fetch = async (url) => {
      const urlStr = String(url);
      callsOutage.push(urlStr);
      if (urlStr.includes('youtube.com/youtubei/v1/')) {
        return { ok: false, status: 503, statusText: 'Unavailable' };
      }
      if (urlStr.includes('/api/v1/search')) {
        return {
          ok: true,
          status: 200,
          json: async () => [
            { videoId: 'inv_out_001', title: 'Outage Recovery Song', author: 'Band', lengthSeconds: 210 },
          ],
        };
      }
      return { ok: false, status: 503, statusText: 'Unavailable' };
    };

    const p3 = createDefaultMediaProvider();
    const outageRes = await p3.searchTracks('Outage Recovery Song');
    assert.deepStrictEqual(
      outageRes.map((t) => t.id),
      ['inv_out_001']
    );
    assert.strictEqual(
      callsOutage.filter((u) => u.includes('/api/v1/search')).length,
      1,
      'searchTracks Invidious fallback must stop after 1 page even when result count < 15'
    );

    // 4. Total outage including all Invidious instances -> throws MediaProviderUnavailableError
    global.fetch = async () => ({ ok: false, status: 503, statusText: 'Unavailable' });
    const p4 = createDefaultMediaProvider();
    await assert.rejects(
      () => p4.searchTracks('Complete Network Outage'),
      (err) => err instanceof MediaProviderUnavailableError
    );
  } finally {
    global.fetch = originalFetch;
  }
});

test('Fast searchTracks High-Coverage & Variant Parallelism: 1 request on high-coverage single song, parallel songs+videos on "Ao Vivo" / "Remix"', async () => {
  const originalFetch = global.fetch;
  const { createDefaultMediaProvider } = require('../src/index');
  const {
    YTM_SONGS_SEARCH_PARAMS,
    YTM_VIDEOS_SEARCH_PARAMS,
  } = require('../src/infra/innerTubeClient');

  const makeYtmShelf = (items) => ({
    contents: {
      tabbedSearchResultsRenderer: {
        tabs: [
          {
            tabRenderer: {
              content: {
                sectionListRenderer: {
                  contents: [{ musicShelfRenderer: { contents: items } }],
                },
              },
            },
          },
        ],
      },
    },
  });

  const makeYtmItem = (id, title, artist) => ({
    musicResponsiveListItemRenderer: {
      playlistItemData: { videoId: id },
      flexColumns: [
        { musicResponsiveListItemFlexColumnRenderer: { text: { runs: [{ text: title }] } } },
        {
          musicResponsiveListItemFlexColumnRenderer: {
            text: { runs: [{ text: artist }, { text: ' • ' }, { text: '3:20' }] },
          },
        },
      ],
    },
  });

  try {
    // 1. Single official song with high query coverage (>= 0.75) returns in 1 request without querying YTM Videos
    const callsSingle = [];
    global.fetch = async (url, init) => {
      const body = init?.body ? JSON.parse(init.body) : null;
      callsSingle.push(body?.params);
      if (body?.params === YTM_SONGS_SEARCH_PARAMS) {
        return {
          ok: true,
          status: 200,
          json: async () => makeYtmShelf([makeYtmItem('exact_song_1', 'Rare Track', 'Indie Band')]),
        };
      }
      throw new Error(`Must NOT perform second request when songs[0] already has high coverage`);
    };

    const p1 = createDefaultMediaProvider();
    const resSingle = await p1.searchTracks('Indie Band Rare Track');
    assert.deepStrictEqual(callsSingle, [YTM_SONGS_SEARCH_PARAMS]);
    assert.deepStrictEqual(
      resSingle.map((t) => t.id),
      ['exact_song_1']
    );

    // 2. Variant query ("Ao Vivo") dispatches YTM Songs and YTM Videos in parallel (even when Songs returns >= 3 studio items)
    let resolveSongs;
    let videosStartedWhileSongsPending = false;
    let songsPending = false;
    const variantParams = [];

    global.fetch = (url, init) => {
      const body = init?.body ? JSON.parse(init.body) : null;
      variantParams.push(body?.params);

      if (body?.params === YTM_SONGS_SEARCH_PARAMS) {
        songsPending = true;
        return new Promise((resolve) => {
          resolveSongs = () => {
            songsPending = false;
            resolve({
              ok: true,
              status: 200,
              json: async () =>
                makeYtmShelf([
                  makeYtmItem('studio_1', 'Música', 'Artista'),
                  makeYtmItem('studio_2', 'Música (Versão Estúdio)', 'Artista'),
                  makeYtmItem('studio_3', 'Música (Remaster)', 'Artista'),
                ]),
            });
          };
        });
      }

      if (body?.params === YTM_VIDEOS_SEARCH_PARAMS) {
        videosStartedWhileSongsPending = songsPending;
        if (resolveSongs) resolveSongs();
        return Promise.resolve({
          ok: true,
          status: 200,
          json: async () =>
            makeYtmShelf([makeYtmItem('live_vid_1', 'Artista - Música (Ao Vivo)', 'Artista')]),
        });
      }

      throw new Error(`Unexpected fetch in variant test: ${url}`);
    };

    const p2 = createDefaultMediaProvider();
    const resLive = await p2.searchTracks('Artista Música Ao Vivo');
    assert.strictEqual(
      videosStartedWhileSongsPending,
      true,
      'Variant query must fire YTM Songs and YTM Videos in parallel'
    );
    assert.strictEqual(variantParams.length, 2);
    assert.strictEqual(
      resLive[0].id,
      'live_vid_1',
      'Live video variant must be promoted ahead of studio songs'
    );

    // 3. Variant query ("Remix") also queries songs + videos in parallel and surfaces the remix
    const remixCalls = [];
    global.fetch = async (url, init) => {
      const body = init?.body ? JSON.parse(init.body) : null;
      remixCalls.push(body?.params);
      if (body?.params === YTM_SONGS_SEARCH_PARAMS) {
        return {
          ok: true,
          status: 200,
          json: async () =>
            makeYtmShelf([
              makeYtmItem('orig_1', 'Blinding Lights', 'The Weeknd'),
              makeYtmItem('orig_2', 'Save Your Tears', 'The Weeknd'),
              makeYtmItem('orig_3', 'Starboy', 'The Weeknd'),
            ]),
        };
      }
      if (body?.params === YTM_VIDEOS_SEARCH_PARAMS) {
        return {
          ok: true,
          status: 200,
          json: async () =>
            makeYtmShelf([makeYtmItem('remix_vid_1', 'Blinding Lights (Club Remix)', 'DJ Remix')]),
        };
      }
      throw new Error(`Unexpected fetch in remix test: ${url}`);
    };

    const p3 = createDefaultMediaProvider();
    const resRemix = await p3.searchTracks('Blinding Lights Remix');
    assert.strictEqual(remixCalls.length, 2);
    assert.strictEqual(resRemix[0].id, 'remix_vid_1');
  } finally {
    global.fetch = originalFetch;
  }
});

function createYtmSearchFixtures() {
  const makeItem = (id, title, artist, duration = '3:20') => ({
    musicResponsiveListItemRenderer: {
      playlistItemData: { videoId: id },
      flexColumns: [
        { musicResponsiveListItemFlexColumnRenderer: { text: { runs: [{ text: title }] } } },
        {
          musicResponsiveListItemFlexColumnRenderer: {
            text: { runs: [{ text: artist }, { text: ' • ' }, { text: duration }] },
          },
        },
      ],
    },
  });
  const makeShelf = (items) => ({
    contents: {
      tabbedSearchResultsRenderer: {
        tabs: [
          {
            tabRenderer: {
              content: {
                sectionListRenderer: { contents: [{ musicShelfRenderer: { contents: items } }] },
              },
            },
          },
        ],
      },
    },
  });
  return { makeItem, makeShelf };
}

test('searchTracksPage Empty Results: returns empty page with artists and no Invidious when YTM and/or InnerTube respond HTTP 200 empty, and still falls back when both fail', async () => {
  const originalFetch = global.fetch;
  const { createDefaultMediaProvider } = require('../src/index');
  const { MediaProviderUnavailableError } = require('../src/contract/mediaProvider');
  const {
    YTM_SONGS_SEARCH_PARAMS,
    YTM_VIDEOS_SEARCH_PARAMS,
  } = require('../src/infra/innerTubeClient');
  const { makeShelf } = createYtmSearchFixtures();

  const okJson = (data) => ({ ok: true, status: 200, json: async () => data });
  const unavailable = { ok: false, status: 503, statusText: 'Unavailable' };
  const artistShelf = makeShelf([
    {
      musicResponsiveListItemRenderer: {
        navigationEndpoint: { browseEndpoint: { browseId: 'UC_empty_artist' } },
        flexColumns: [
          { musicResponsiveListItemFlexColumnRenderer: { text: { runs: [{ text: 'Some Artist' }] } } },
        ],
      },
    },
  ]);

  const installFetch = ({ songsOk, videosOk, innerTubeOk, invidiousOk = false }) => {
    const invidiousCalls = [];
    global.fetch = async (url, init) => {
      const urlStr = String(url);
      if (urlStr.includes('music.youtube.com/youtubei/v1/search')) {
        const { params } = JSON.parse(init.body);
        if (params === YTM_SONGS_SEARCH_PARAMS) return songsOk ? okJson({ contents: {} }) : unavailable;
        if (params === YTM_VIDEOS_SEARCH_PARAMS) return videosOk ? okJson({ contents: {} }) : unavailable;
        return okJson(artistShelf);
      }
      if (urlStr.includes('www.youtube.com/youtubei/v1/search')) {
        return innerTubeOk ? okJson({ contents: {} }) : unavailable;
      }
      if (urlStr.includes('/api/v1/search')) {
        invidiousCalls.push(urlStr);
        return invidiousOk
          ? okJson([{ videoId: 'inv_page_01', title: 'Recovered', author: 'Band', lengthSeconds: 210 }])
          : unavailable;
      }
      return unavailable;
    };
    return invidiousCalls;
  };

  try {
    const healthyScenarios = [
      { songsOk: true, videosOk: true, innerTubeOk: true },
      { songsOk: true, videosOk: false, innerTubeOk: false },
      { songsOk: false, videosOk: true, innerTubeOk: false },
      { songsOk: false, videosOk: false, innerTubeOk: true },
    ];
    for (const scenario of healthyScenarios) {
      const label = JSON.stringify(scenario);
      const invidiousCalls = installFetch(scenario);
      const page = await createDefaultMediaProvider().searchTracksPage('Nonexistent Song XYZ 99999');
      assert.deepStrictEqual(Object.keys(page).sort(), ['artists', 'continuationToken', 'tracks'], label);
      assert.deepStrictEqual(page.tracks, [], label);
      assert.deepStrictEqual(page.artists.map((a) => a.id), ['UC_empty_artist'], label);
      assert.strictEqual(page.continuationToken, null, label);
      assert.strictEqual(invidiousCalls.length, 0, label);
    }

    const bothDown = { songsOk: false, videosOk: false, innerTubeOk: false };
    const recoveredCalls = installFetch({ ...bothDown, invidiousOk: true });
    const recovered = await createDefaultMediaProvider().searchTracksPage('Recovered Band');
    assert.strictEqual(recovered.tracks[0].id, 'inv_page_01');
    assert.ok(recoveredCalls.length > 0, 'Total primary outage must still reach Invidious');

    installFetch(bothDown);
    await assert.rejects(
      () => createDefaultMediaProvider().searchTracksPage('Complete Network Outage'),
      (err) => err instanceof MediaProviderUnavailableError
    );
  } finally {
    global.fetch = originalFetch;
  }
});

test('Fast searchTracks Early Return: requires a title match beyond the artist name and >= 2 query tokens, and treats "Tiny Desk" as a video variant', async () => {
  const originalFetch = global.fetch;
  const { createDefaultMediaProvider } = require('../src/index');
  const {
    YTM_SONGS_SEARCH_PARAMS,
    YTM_VIDEOS_SEARCH_PARAMS,
  } = require('../src/infra/innerTubeClient');
  const { makeItem, makeShelf } = createYtmSearchFixtures();

  const runSearch = async (query, songs, videos) => {
    const params = [];
    global.fetch = async (url, init) => {
      assert.ok(String(url).includes('music.youtube.com/youtubei/v1/search'), `Unexpected fetch: ${url}`);
      const body = JSON.parse(init.body);
      params.push(body.params);
      const items = body.params === YTM_SONGS_SEARCH_PARAMS ? songs : videos;
      return { ok: true, status: 200, json: async () => makeShelf(items) };
    };
    const tracks = await createDefaultMediaProvider().searchTracks(query);
    return { ids: tracks.map((t) => t.id), params };
  };
  const SONGS_THEN_VIDEOS = [YTM_SONGS_SEARCH_PARAMS, YTM_VIDEOS_SEARCH_PARAMS];

  try {
    // 3/4 dos tokens batem só no artista: precisa consultar Videos
    const lana = await runSearch(
      'Lana Del Rey Serial',
      [makeItem('lana_song_1', 'Summertime Sadness', 'Lana Del Rey')],
      [makeItem('lana_video1', 'Serial Killer', 'Lana Del Rey')]
    );
    assert.deepStrictEqual(lana.params, SONGS_THEN_VIDEOS);
    assert.ok(lana.ids.includes('lana_video1'), 'Must surface "Serial Killer" from YTM Videos');

    // Busca só pelo artista e busca de 1 palavra também complementam com Videos
    const artistOnly = await runSearch(
      'Lana Del Rey',
      [makeItem('lana_song_1', 'Summertime Sadness', 'Lana Del Rey')],
      [makeItem('lana_video1', 'Serial Killer', 'Lana Del Rey')]
    );
    assert.deepStrictEqual(artistOnly.params, SONGS_THEN_VIDEOS);
    assert.deepStrictEqual(artistOnly.ids, ['lana_song_1', 'lana_video1']);

    const singleToken = await runSearch(
      'YungLixo',
      [makeItem('lixo_song_1', 'Faixa Oficial', 'YungLixo')],
      [makeItem('lixo_video1', 'Faixa Indie', 'YungLixo')]
    );
    assert.deepStrictEqual(singleToken.params, SONGS_THEN_VIDEOS);
    assert.deepStrictEqual(singleToken.ids, ['lixo_song_1', 'lixo_video1']);

    // Título casa: continua em 1 request (e preserva a faixa oficial curta)
    const majesty = await runSearch(
      'The Beatles Her Majesty',
      [makeItem('beatles_hm1', 'Her Majesty', 'The Beatles', '0:26')],
      []
    );
    assert.deepStrictEqual(majesty.params, [YTM_SONGS_SEARCH_PARAMS]);
    assert.deepStrictEqual(majesty.ids, ['beatles_hm1']);

    // "Tiny Desk": songs + videos em paralelo, mesmo com 3 faixas de estúdio
    let releaseSongs;
    let videosStartedWhileSongsPending = false;
    const songsGate = new Promise((resolve) => {
      releaseSongs = resolve;
    });
    let songsPending = false;
    const tinyDeskParams = [];
    global.fetch = async (url, init) => {
      const { params } = JSON.parse(init.body);
      tinyDeskParams.push(params);
      if (params === YTM_SONGS_SEARCH_PARAMS) {
        songsPending = true;
        // Sem paralelismo, o timeout libera a resposta para o teste falhar na asserção em vez de travar
        const timer = setTimeout(releaseSongs, 500);
        await songsGate;
        clearTimeout(timer);
        songsPending = false;
        return {
          ok: true,
          status: 200,
          json: async () =>
            makeShelf([
              makeItem('mac_studio1', 'Ladders', 'Mac Miller'),
              makeItem('mac_studio2', 'Small Worlds', 'Mac Miller'),
              makeItem('mac_studio3', '2009', 'Mac Miller'),
            ]),
        };
      }
      videosStartedWhileSongsPending = songsPending;
      releaseSongs();
      return {
        ok: true,
        status: 200,
        json: async () =>
          makeShelf([makeItem('mac_tinydsk', 'Mac Miller: NPR Music Tiny Desk Concert', 'NPR Music', '17:30')]),
      };
    };
    const tinyDesk = await createDefaultMediaProvider().searchTracks('Mac Miller Tiny Desk');
    assert.strictEqual(videosStartedWhileSongsPending, true);
    assert.deepStrictEqual(tinyDeskParams, SONGS_THEN_VIDEOS);
    assert.strictEqual(tinyDesk[0].id, 'mac_tinydsk');
  } finally {
    global.fetch = originalFetch;
  }
});

test('Fast searchTracks Fallback Filter: drops < 45s videos from InnerTube and Invidious while keeping unknown durations', async () => {
  const originalFetch = global.fetch;
  const { createDefaultMediaProvider } = require('../src/index');
  const okJson = (data) => ({ ok: true, status: 200, json: async () => data });
  const unavailable = { ok: false, status: 503, statusText: 'Unavailable' };
  const makeVideo = (videoId, duration) => ({
    videoRenderer: {
      videoId,
      title: { runs: [{ text: 'Some Song' }] },
      ownerText: { runs: [{ text: 'Band' }] },
      ...(duration ? { lengthText: { simpleText: duration } } : {}),
    },
  });

  const searchWithInnerTube = async (videos) => {
    let invidiousCalls = 0;
    global.fetch = async (url) => {
      const urlStr = String(url);
      if (urlStr.includes('/api/v1/search')) invidiousCalls += 1;
      if (!urlStr.includes('www.youtube.com/youtubei/v1/search')) return unavailable;
      return okJson({
        contents: { sectionListRenderer: { contents: [{ itemSectionRenderer: { contents: videos } }] } },
      });
    };
    const tracks = await createDefaultMediaProvider().searchTracks('Some Song Band');
    return { ids: tracks.map((t) => t.id), invidiousCalls };
  };

  try {
    const mixed = await searchWithInnerTube([
      makeVideo('it_short_01', '0:20'),
      makeVideo('it_full_001', '3:20'),
      makeVideo('it_unknown1'),
    ]);
    assert.deepStrictEqual(mixed.ids, ['it_full_001', 'it_unknown1']);

    const onlyShorts = await searchWithInnerTube([makeVideo('it_short_01', '0:20')]);
    assert.deepStrictEqual(onlyShorts, { ids: [], invidiousCalls: 0 });

    global.fetch = async (url) =>
      String(url).includes('/api/v1/search')
        ? okJson([
            { videoId: 'inv_short_1', title: 'Some Song', author: 'Band', lengthSeconds: 20 },
            { videoId: 'inv_full_01', title: 'Some Song', author: 'Band', lengthSeconds: 200 },
          ])
        : unavailable;
    const invidious = await createDefaultMediaProvider().searchTracks('Some Song Band');
    assert.deepStrictEqual(invidious.map((t) => t.id), ['inv_full_01']);
  } finally {
    global.fetch = originalFetch;
  }
});

test('searchTracksPage Fallback Filter: drops < 45s videos from InnerTube and Invidious on first and continuation pages', async () => {
  const originalFetch = global.fetch;
  const { createDefaultMediaProvider } = require('../src/index');
  const okJson = (data) => ({ ok: true, status: 200, json: async () => data });
  const unavailable = { ok: false, status: 503, statusText: 'Unavailable' };
  const makeVideo = (videoId, duration) => ({
    videoRenderer: {
      videoId,
      title: { runs: [{ text: 'Some Song' }] },
      ownerText: { runs: [{ text: 'Band' }] },
      ...(duration ? { lengthText: { simpleText: duration } } : {}),
    },
  });
  const makePage = (videos, continuation) =>
    okJson({
      contents: {
        sectionListRenderer: {
          contents: [{ itemSectionRenderer: { contents: videos } }],
          ...(continuation ? { continuations: [{ nextContinuationData: { continuation } }] } : {}),
        },
      },
    });

  try {
    // InnerTube: uma página só com vídeos curtos não conta para o alvo, então busca a próxima
    global.fetch = async (url, init) => {
      if (!String(url).includes('www.youtube.com/youtubei/v1/search')) return unavailable;
      const { continuation } = JSON.parse(init.body);
      if (!continuation) return makePage([makeVideo('it_short_01', '0:20')], 'PAGE_2');
      if (continuation === 'PAGE_2') {
        return makePage([makeVideo('it_full_001', '3:20'), makeVideo('it_unknown1')], 'PAGE_3');
      }
      return makePage([makeVideo('it_short_02', '0:15'), makeVideo('it_full_002', '4:00')]);
    };
    const provider1 = createDefaultMediaProvider();
    const first = await provider1.searchTracksPage('Some Song Band', { targetCount: 2 });
    assert.deepStrictEqual(first.tracks.map((t) => t.id), ['it_full_001', 'it_unknown1']);
    assert.strictEqual(first.continuationToken, 'PAGE_3');
    const second = await provider1.searchTracksPage('Some Song Band', {
      targetCount: 2,
      continuationToken: first.continuationToken,
    });
    assert.deepStrictEqual(second.tracks.map((t) => t.id), ['it_full_002']);

    // Invidious: página inicial e continuação via cursor
    global.fetch = async (url) => {
      const match = /\/api\/v1\/search.*[?&]page=(\d+)/.exec(String(url));
      if (!match) return unavailable;
      const n = match[1];
      return okJson([
        { videoId: `inv_short_${n}`, title: 'Some Song', author: 'Band', lengthSeconds: 20 },
        { videoId: `inv_full_0${n}`, title: 'Some Song', author: 'Band', lengthSeconds: 200 },
      ]);
    };
    const provider2 = createDefaultMediaProvider();
    const invFirst = await provider2.searchTracksPage('Some Song Band', { targetCount: 2 });
    assert.deepStrictEqual(invFirst.tracks.map((t) => t.id), ['inv_full_01']);
    assert.ok(invFirst.continuationToken, 'Must keep the cursor so Load More still works');
    const invSecond = await provider2.searchTracksPage('Some Song Band', {
      targetCount: 2,
      continuationToken: invFirst.continuationToken,
    });
    assert.deepStrictEqual(invSecond.tracks.map((t) => t.id), ['inv_full_02']);
  } finally {
    global.fetch = originalFetch;
  }
});
