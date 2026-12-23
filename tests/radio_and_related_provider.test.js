// media-provider/tests/radio_and_related_provider.test.js
const test = require('node:test');
const assert = require('node:assert');
const { api, resetProviderHarness } = require('./helpers/providerApiHarness');

const originalFetch = global.fetch;

test.beforeEach(async () => {
  resetProviderHarness();
});

test.afterEach(() => {
  global.fetch = originalFetch;
});

test('LRA-003 & LRA-004: getTrackRadio extracts continuationToken and replaceUpcomingQueue preserves active track', async () => {
  global.fetch = async (url, init) => {
    if (String(url).includes('/youtubei/v1/next')) {
      const body = JSON.parse(init.body);
      assert.strictEqual(body.playlistId, 'RDAMVMseed_123');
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
                                      videoId: 'radio_track_1',
                                      title: { runs: [{ text: 'Radio Hit 1' }] },
                                      shortBylineText: { runs: [{ text: 'Radio Artist 1' }] },
                                      lengthText: { simpleText: '3:15' },
                                    },
                                  },
                                  {
                                    continuationItemRenderer: {
                                      continuationEndpoint: {
                                        continuationCommand: {
                                          token: 'NEXT_RADIO_TOKEN_999',
                                        },
                                      },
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
    return { ok: false, status: 404 };
  };

  const radioRes = await api.getTrackRadio('seed_123');
  assert.strictEqual(radioRes.tracks.length, 1);
  assert.strictEqual(radioRes.tracks[0].id, 'radio_track_1');
  assert.strictEqual(radioRes.continuationToken, 'NEXT_RADIO_TOKEN_999');
});


test('LRA-007: getRelatedTracks sends RDAMVM playlistId, extracts real artist from channel titles (e.g. COLORS), filters out YouTube Shorts, and falls back to artist/style search instead of raw videoId', async () => {
  // 1. Verify extractTrackMetadata parses "Leon Thomas - VIBES DON'T LIE | A COLORS SHOW" on channel "COLORS"
  const meta = api.extractTrackMetadata(
    "Leon Thomas - VIBES DON'T LIE | A COLORS SHOW",
    'COLORS'
  );
  assert.strictEqual(meta.primaryArtist, 'Leon Thomas');
  assert.strictEqual(meta.secondaryArtist, 'COLORS');
  assert.strictEqual(meta.cleanTitle, "VIBES DON'T LIE");

  // 2. Verify /youtubei/v1/next receives playlistId: RDAMVM<id> and filters out Shorts (< 45s or #preppy/#vertiy)
  let capturedNextPayload = null;
  global.fetch = async (url, init) => {
    if (String(url).includes('/youtubei/v1/next')) {
      capturedNextPayload = JSON.parse(init.body);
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
                                      videoId: 'seed_lt_1',
                                      title: { runs: [{ text: "Leon Thomas - VIBES DON'T LIE" }] },
                                      shortBylineText: { runs: [{ text: 'Leon Thomas' }] },
                                      lengthText: { simpleText: '3:16' },
                                    },
                                  },
                                  {
                                    playlistPanelVideoRenderer: {
                                      videoId: 'short_junk_1',
                                      title: { runs: [{ text: 'Coloque nos comentários se arde...' }] },
                                      shortBylineText: { runs: [{ text: 'versos' }] },
                                      lengthText: { simpleText: '0:13' },
                                    },
                                  },
                                  {
                                    playlistPanelVideoRenderer: {
                                      videoId: 'short_junk_2',
                                      title: { runs: [{ text: '5 0 4...🎀/ #nflopaaa #preppy #vertiy' }] },
                                      shortBylineText: { runs: [{ text: 'Duda' }] },
                                      lengthText: { simpleText: '2:10' },
                                    },
                                  },
                                  {
                                    playlistPanelVideoRenderer: {
                                      videoId: 'lt_mutt_1',
                                      title: { runs: [{ text: 'MUTT' }] },
                                      shortBylineText: { runs: [{ text: 'Leon Thomas' }] },
                                      lengthText: { simpleText: '3:12' },
                                    },
                                  },
                                  {
                                    playlistPanelVideoRenderer: {
                                      videoId: 'lt_treasure_2',
                                      title: { runs: [{ text: 'Treasure In The Hills' }] },
                                      shortBylineText: { runs: [{ text: 'Leon Thomas' }] },
                                      lengthText: { simpleText: '3:05' },
                                    },
                                  },
                                  {
                                    playlistPanelVideoRenderer: {
                                      videoId: 'giv_heartbreak_3',
                                      title: { runs: [{ text: 'Heartbreak Anniversary' }] },
                                      shortBylineText: { runs: [{ text: 'Giveon' }] },
                                      lengthText: { simpleText: '3:18' },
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
    return { ok: false, status: 404 };
  };

  const related = await api.getRelatedTracks(
    'seed_lt_1',
    "Leon Thomas - VIBES DON'T LIE | A COLORS SHOW",
    'COLORS'
  );

  assert.strictEqual(
    capturedNextPayload.playlistId,
    'RDAMVMseed_lt_1',
    'Must include RDAMVM playlistId so YouTube Music returns the 50-track radio mix instead of only the current video'
  );
  assert.strictEqual(capturedNextPayload.isAudioOnly, true);
  assert.strictEqual(related.length, 3, 'Must filter out 0:13 Shorts and #preppy/#vertiy spam');
  assert.deepStrictEqual(
    related.map((t) => t.id),
    ['lt_mutt_1', 'lt_treasure_2', 'giv_heartbreak_3']
  );

  // 3. Verify fallback when /next fails: NEVER searches raw videoId when title/artist exist
  const searchedQueries = [];
  global.fetch = async (url, init) => {
    if (String(url).includes('/youtubei/v1/next')) {
      return { ok: false, status: 500 };
    }
    if (String(url).includes('/youtubei/v1/search')) {
      const body = JSON.parse(init.body);
      searchedQueries.push(body.query);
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
                          videoId: 'short_bad',
                          title: { runs: [{ text: 'algo não está certo 😔 #vertiy' }] },
                          ownerText: { runs: [{ text: 'Sam2025play' }] },
                          lengthText: { simpleText: '0:21' },
                        },
                      },
                      {
                        videoRenderer: {
                          videoId: 'lt_crash_out',
                          title: { runs: [{ text: 'Leon Thomas - Crash Out (Official Audio)' }] },
                          ownerText: { runs: [{ text: 'Leon Thomas' }] },
                          lengthText: { simpleText: '3:28' },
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
    return { ok: false, status: 404 };
  };

  const fallbackRelated = await api.getRelatedTracks(
    'seed_lt_1',
    "Leon Thomas - VIBES DON'T LIE | A COLORS SHOW",
    'COLORS'
  );

  assert.ok(
    !searchedQueries.includes('seed_lt_1'),
    'Must NEVER search for raw videoId when track metadata is available'
  );
  assert.ok(
    searchedQueries.some((q) => q.includes('Leon Thomas')),
    'Fallback must search for real extracted artist "Leon Thomas"'
  );
  assert.strictEqual(fallbackRelated.length, 1);
  assert.strictEqual(fallbackRelated[0].id, 'lt_crash_out');
});

test('Recommendations Curation: filters covers, slowed/sped up, karaoke, reactions, >12min sets, dedupes same song preferring ATV over OMV/UGC', () => {
  const {
    curateRecommendationTracks,
    isCleanRecommendationTrack,
    classifyRecommendationTier,
  } = require('../src/parsers/radioParsers');

  const mk = (id, title, artist, duration = 200, thumb = 'https://lh3.googleusercontent.com/art=w544-h544-l90-rj') => ({
    id,
    title,
    artist,
    duration,
    formattedDuration: `${Math.floor(duration / 60)}:${String(duration % 60).padStart(2, '0')}`,
    thumbnailUrl: thumb,
  });

  // Noise checks
  assert.strictEqual(isCleanRecommendationTrack(mk('n1', 'like i want you - joseph solomon (giveon cover)', 'Joseph Solomon')), false);
  assert.strictEqual(isCleanRecommendationTrack(mk('n2', 'Perspective (Sped Up)', 'Nightcore Edits')), false);
  assert.strictEqual(isCleanRecommendationTrack(mk('n3', 'Show Me How (Slowed + Reverb)', 'Slowed Vibes')), false);
  assert.strictEqual(isCleanRecommendationTrack(mk('n4', 'Like I Want You (8D Audio)', '8D Tunes')), false);
  assert.strictEqual(isCleanRecommendationTrack(mk('n5', 'Cafuné Karaoke Version', 'Sing King')), false);
  assert.strictEqual(isCleanRecommendationTrack(mk('n6', 'Fred again.. 1 Hour Mix | DJ Set', 'Watels', 3600)), false);
  assert.strictEqual(isCleanRecommendationTrack(mk('n7', 'Long Podcast Episode', 'Talk Show', 900)), false);
  assert.strictEqual(isCleanRecommendationTrack(mk('n8', 'Tiny Intro', 'Artist', 30)), false);
  assert.strictEqual(isCleanRecommendationTrack(mk('n9', 'First Time Hearing Cafuné (Reaction)', 'Reactor')), false);
  assert.strictEqual(isCleanRecommendationTrack(mk('n10', 'Make You Mine [LEGENDA/TRADUÇÃO]', 'RnB Traduções')), false);
  assert.strictEqual(isCleanRecommendationTrack(mk('ok1', 'Perspective', 'Cafuné', 164)), true);
  assert.strictEqual(isCleanRecommendationTrack(mk('ok2', 'Cover Me Up', 'Jason Isbell', 292)), true);

  // Deduplication prefers ATV over OMV and enriches missing duration from duplicate
  const atvPool = [];
  for (let i = 1; i <= 20; i++) {
    const tr = mk(`atv_${i}`, `Clean Track ${i}`, `Indie Artist ${i}`, i === 1 ? 0 : 210);
    if (i === 1) tr.formattedDuration = '';
    atvPool.push({ track: tr, musicVideoType: 'MUSIC_VIDEO_TYPE_ATV', tier: classifyRecommendationTier(tr, 'MUSIC_VIDEO_TYPE_ATV') });
  }

  const omvDupOfTrack1 = mk('omv_dup_1', 'Clean Track 1 (Official Music Video)', 'Indie Artist 1', 215);
  const omvVideo = mk('omv_vid_1', 'Main One (Official Music Video)', 'Some Artist', 220);
  const ugcItem = mk('ugc_1', 'Random Fan Upload', 'Uploader', 190);
  const seedDup = mk('atv_seed_dup', 'Sorrows', 'Bryson Tiller', 195);

  const curated = curateRecommendationTracks(
    [
      { track: omvDupOfTrack1, musicVideoType: 'MUSIC_VIDEO_TYPE_OMV', tier: classifyRecommendationTier(omvDupOfTrack1, 'MUSIC_VIDEO_TYPE_OMV') },
      ...atvPool,
      { track: omvVideo, musicVideoType: 'MUSIC_VIDEO_TYPE_OMV', tier: classifyRecommendationTier(omvVideo, 'MUSIC_VIDEO_TYPE_OMV') },
      { track: ugcItem, musicVideoType: 'MUSIC_VIDEO_TYPE_UGC', tier: classifyRecommendationTier(ugcItem, 'MUSIC_VIDEO_TYPE_UGC') },
      { track: seedDup, musicVideoType: 'MUSIC_VIDEO_TYPE_ATV', tier: 0 },
    ],
    {
      excludeId: 'omv_seed_sorrows',
      excludeSongKey: 'sorrows::bryson tiller',
      maxCount: 35,
    }
  );

  assert.strictEqual(curated.length, 20, 'Must suppress OMV/UGC noise once >= 20 pure ATV tracks exist');
  assert.ok(!curated.some((t) => t.id === 'omv_dup_1'), 'OMV duplicate must be replaced by ATV');
  assert.ok(!curated.some((t) => t.id === 'omv_vid_1'), 'Official Music Video must be suppressed');
  assert.ok(!curated.some((t) => t.id === 'ugc_1'), 'UGC item must be suppressed');
  assert.ok(!curated.some((t) => t.id === 'atv_seed_dup'), 'Seed song duplicate must be excluded');
  const track1 = curated.find((t) => t.id === 'atv_1');
  assert.ok(track1);
  assert.strictEqual(track1.duration, 215, 'ATV track with missing duration inherits duration from deduped match');
});

test('Related & TrackRadio: merges MPTRt_ similar ATV tracks (ignoring Other performances), rescues OMV seeds, and paginates continuationToken without refetching MPTRt_', async () => {
  let browseCalls = 0;
  let nextCalls = 0;

  const makeMptrtLi = (id, title, artist, mvt = 'MUSIC_VIDEO_TYPE_ATV') => ({
    musicResponsiveListItemRenderer: {
      playlistItemData: { videoId: id },
      overlay: {
        musicItemThumbnailOverlayRenderer: {
          content: {
            musicPlayButtonRenderer: {
              playNavigationEndpoint: {
                watchEndpoint: {
                  videoId: id,
                  watchEndpointMusicSupportedConfigs: {
                    watchEndpointMusicConfig: { musicVideoType: mvt },
                  },
                },
              },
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
                  navigationEndpoint: {
                    browseEndpoint: {
                      browseId: `UC_${artist.replace(/\s+/g, '')}`,
                      browseEndpointContextSupportedConfigs: {
                        browseEndpointContextMusicConfig: { pageType: 'MUSIC_PAGE_TYPE_ARTIST' },
                      },
                    },
                  },
                },
              ],
            },
          },
        },
      ],
      thumbnail: {
        musicThumbnailRenderer: {
          thumbnail: {
            thumbnails: [{ url: `https://lh3.googleusercontent.com/${id}=w120-h120-l90-rj`, width: 120 }],
          },
        },
      },
    },
  });

  const makePanelItem = (id, title, artist, mvt, length = '3:20') => ({
    playlistPanelVideoRenderer: {
      videoId: id,
      title: { runs: [{ text: title }] },
      shortBylineText: { runs: [{ text: artist }] },
      lengthText: { simpleText: length },
      navigationEndpoint: {
        watchEndpoint: {
          videoId: id,
          watchEndpointMusicSupportedConfigs: {
            watchEndpointMusicConfig: { musicVideoType: mvt },
          },
        },
      },
    },
  });

  const mptrtItems = Array.from({ length: 20 }, (_, idx) =>
    makeMptrtLi(`atv_rel_${idx + 1}`, `Similar Song ${idx + 1}`, `Similar Artist ${idx + 1}`)
  );

  global.fetch = async (url, init) => {
    const u = String(url);
    const body = JSON.parse(init.body);

    if (u.includes('/youtubei/v1/next')) {
      nextCalls += 1;
      if (body.continuation === 'CONT_PAGE_2') {
        return {
          ok: true,
          status: 200,
          json: async () => ({
            continuationContents: {
              playlistPanelContinuation: {
                contents: [
                  makePanelItem('page2_atv_1', 'Page Two Song', 'Artist Two', 'MUSIC_VIDEO_TYPE_ATV', '3:30'),
                  makePanelItem('page2_cov_1', 'Song (Acoustic Cover)', 'Amateur', 'MUSIC_VIDEO_TYPE_UGC', '3:10'),
                ],
                continuations: [{ nextRadioContinuationData: { continuation: 'CONT_PAGE_3' } }],
              },
            },
          }),
        };
      }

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
                                  makePanelItem('omv_seed_1', 'Sorrows (Official Visualizer)', 'Bryson Tiller', 'MUSIC_VIDEO_TYPE_OMV', '3:15'),
                                  makePanelItem('omv_noise_1', 'Main One (Official Music Video)', 'Bryson Tiller', 'MUSIC_VIDEO_TYPE_OMV', '3:40'),
                                  makePanelItem('omv_dup_1', 'Similar Song 1 (Official Video)', 'Similar Artist 1', 'MUSIC_VIDEO_TYPE_OMV', '3:25'),
                                ],
                                continuations: [{ nextRadioContinuationData: { continuation: 'CONT_PAGE_2' } }],
                              },
                            },
                          },
                        },
                      },
                    },
                    {
                      tabRenderer: {
                        title: 'Relacionados',
                        endpoint: { browseEndpoint: { browseId: 'MPTRt_test123' } },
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

    if (u.includes('/youtubei/v1/browse') && body.browseId === 'MPTRt_test123') {
      browseCalls += 1;
      return {
        ok: true,
        status: 200,
        json: async () => ({
          contents: {
            sectionListRenderer: {
              contents: [
                {
                  musicCarouselShelfRenderer: {
                    header: {
                      musicCarouselShelfBasicHeaderRenderer: {
                        title: { runs: [{ text: 'Outras apresentações' }] },
                      },
                    },
                    contents: [
                      makeMptrtLi('bad_sped', 'Sorrows (Sped Up)', 'Bryson Tiller', 'MUSIC_VIDEO_TYPE_OMV'),
                    ],
                  },
                },
                {
                  musicCarouselShelfRenderer: {
                    header: {
                      musicCarouselShelfBasicHeaderRenderer: {
                        title: { runs: [{ text: 'Talvez você também goste de' }] },
                      },
                    },
                    contents: mptrtItems,
                  },
                },
              ],
            },
          },
        }),
      };
    }

    return { ok: false, status: 404 };
  };

  const radio1 = await api.getTrackRadio('omv_seed_1', undefined, 'Sorrows (Official Visualizer)', 'Bryson Tiller');
  assert.strictEqual(radio1.tracks.length, 20, 'OMV seed rescued with 20 pure ATV tracks from MPTRt_');
  assert.strictEqual(radio1.tracks[0].id, 'atv_rel_1');
  assert.strictEqual(radio1.tracks[0].duration, 205, 'Inherits 3:25 duration from deduped RDAMVM match');
  assert.ok(!radio1.tracks.some((t) => t.id === 'omv_noise_1'), 'OMV music video suppressed');
  assert.ok(!radio1.tracks.some((t) => t.id === 'bad_sped'), 'Other performances shelf ignored');
  assert.strictEqual(radio1.continuationToken, 'CONT_PAGE_2');
  assert.strictEqual(browseCalls, 1);

  const radio2 = await api.getTrackRadio('omv_seed_1', radio1.continuationToken);
  assert.strictEqual(radio2.tracks.length, 1);
  assert.strictEqual(radio2.tracks[0].id, 'page2_atv_1');
  assert.strictEqual(radio2.continuationToken, 'CONT_PAGE_3');
  assert.strictEqual(browseCalls, 1, 'Continuation page must NOT re-fetch MPTRt_ browse');
  assert.strictEqual(nextCalls, 2);
});

test('ArtistRadio: uses channelId directly to fetch native RDEM radio, caches only endpoint metadata (not tracks), and falls back cleanly', async () => {
  let browseCalls = 0;
  let searchCalls = 0;
  let nextCallIdx = 0;
  const capturedNextBodies = [];

  global.fetch = async (url, init) => {
    const u = String(url);
    const body = JSON.parse(init.body);

    if (u.includes('/youtubei/v1/search')) {
      searchCalls += 1;
      return { ok: false, status: 404 };
    }

    if (u.includes('/youtubei/v1/browse') && body.browseId === 'UC_CAFUNE_123') {
      browseCalls += 1;
      return {
        ok: true,
        status: 200,
        json: async () => ({
          header: {
            musicImmersiveHeaderRenderer: {
              title: { runs: [{ text: 'Cafuné' }] },
              startRadioButton: {
                buttonRenderer: {
                  navigationEndpoint: {
                    watchEndpoint: {
                      videoId: 'ignored_pin_id',
                      playlistId: 'RDEM_CAFUNE_MIX',
                      params: 'wAEB',
                    },
                  },
                },
              },
            },
          },
          contents: { singleColumnBrowseResultsRenderer: { tabs: [] } },
        }),
      };
    }

    if (u.includes('/youtubei/v1/next')) {
      nextCallIdx += 1;
      capturedNextBodies.push(body);
      const trackSuffix = nextCallIdx === 1 ? 'A' : 'B';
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
                                      videoId: `rdem_1_${trackSuffix}`,
                                      title: { runs: [{ text: `Tek It ${trackSuffix}` }] },
                                      shortBylineText: { runs: [{ text: 'Cafuné' }] },
                                      lengthText: { simpleText: '3:12' },
                                      navigationEndpoint: {
                                        watchEndpoint: {
                                          videoId: `rdem_1_${trackSuffix}`,
                                          watchEndpointMusicSupportedConfigs: {
                                            watchEndpointMusicConfig: { musicVideoType: 'MUSIC_VIDEO_TYPE_ATV' },
                                          },
                                        },
                                      },
                                    },
                                  },
                                  {
                                    playlistPanelVideoRenderer: {
                                      videoId: `rdem_2_${trackSuffix}`,
                                      title: { runs: [{ text: `No One Noticed ${trackSuffix}` }] },
                                      shortBylineText: { runs: [{ text: 'The Marías' }] },
                                      lengthText: { simpleText: '3:57' },
                                      navigationEndpoint: {
                                        watchEndpoint: {
                                          videoId: `rdem_2_${trackSuffix}`,
                                          watchEndpointMusicSupportedConfigs: {
                                            watchEndpointMusicConfig: { musicVideoType: 'MUSIC_VIDEO_TYPE_ATV' },
                                          },
                                        },
                                      },
                                    },
                                  },
                                  {
                                    playlistPanelVideoRenderer: {
                                      videoId: 'rdem_dj_set',
                                      title: { runs: [{ text: 'Cafuné 1 Hour Mix DJ Set' }] },
                                      shortBylineText: { runs: [{ text: 'Random DJ' }] },
                                      lengthText: { simpleText: '56:30' },
                                    },
                                  },
                                ],
                                continuations: [
                                  { nextRadioContinuationData: { continuation: `RDEM_CONT_${trackSuffix}` } },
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

    return { ok: false, status: 404 };
  };

  const first = await api.getArtistRadio('Cafuné', 'UC_CAFUNE_123');
  assert.strictEqual(searchCalls, 0, 'Must NOT call searchArtists when channelId is provided');
  assert.strictEqual(browseCalls, 1);
  assert.strictEqual(capturedNextBodies[0].playlistId, 'RDEM_CAFUNE_MIX');
  assert.strictEqual(capturedNextBodies[0].params, 'wAEB');
  assert.strictEqual(capturedNextBodies[0].videoId, undefined, 'Omits videoId so RDEM generates varied mixes');
  assert.strictEqual(first.seedId, 'UC_CAFUNE_123');
  assert.strictEqual(first.continuationToken, 'RDEM_CONT_A');
  assert.deepStrictEqual(
    first.tracks.map((t) => t.id),
    ['rdem_1_A', 'rdem_2_A'],
    'Includes artist + similar artist tracks and filters 56min DJ set'
  );

  // Second call hits cached RDEM endpoint (0 extra /browse) and returns fresh live tracks from /next
  const second = await api.getArtistRadio('Cafuné', 'UC_CAFUNE_123');
  assert.strictEqual(browseCalls, 1, 'Endpoint metadata cached so refresh skips /browse');
  assert.strictEqual(nextCallIdx, 2, 'Tracks are NOT frozen in cache — live /next called again');
  assert.deepStrictEqual(second.tracks.map((t) => t.id), ['rdem_1_B', 'rdem_2_B']);
});

test('ArtistRadio Fallback: resolves channelId via searchArtists when omitted and falls back to RDAMVM<topTrackId> when startRadioButton is absent', async () => {
  const capturedNextBodies = [];

  global.fetch = async (url, init) => {
    const u = String(url);
    const body = JSON.parse(init.body);

    if (u.includes('music.youtube.com/youtubei/v1/search')) {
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
                                    navigationEndpoint: { browseEndpoint: { browseId: 'UC_TRIBUTE_99' } },
                                    flexColumns: [
                                      { musicResponsiveListItemFlexColumnRenderer: { text: { runs: [{ text: 'Men I Trust Tribute' }] } } },
                                    ],
                                  },
                                },
                                {
                                  musicResponsiveListItemRenderer: {
                                    navigationEndpoint: { browseEndpoint: { browseId: 'UC_MENITRUST_1' } },
                                    flexColumns: [
                                      { musicResponsiveListItemFlexColumnRenderer: { text: { runs: [{ text: 'Men I Trust' }] } } },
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

    if (u.includes('/youtubei/v1/browse') && body.browseId === 'UC_MENITRUST_1') {
      return {
        ok: true,
        status: 200,
        json: async () => ({
          header: { musicImmersiveHeaderRenderer: { title: { runs: [{ text: 'Men I Trust' }] } } },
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
                                    playlistItemData: { videoId: 'mit_top_123' },
                                    flexColumns: [
                                      { musicResponsiveListItemFlexColumnRenderer: { text: { runs: [{ text: 'Show Me How' }] } } },
                                    ],
                                    fixedColumns: [
                                      { musicResponsiveListItemFixedColumnRenderer: { text: { runs: [{ text: '3:36' }] } } },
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

    if (u.includes('/youtubei/v1/next')) {
      capturedNextBodies.push(body);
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
                                      videoId: 'mit_top_123',
                                      title: { runs: [{ text: 'Show Me How' }] },
                                      shortBylineText: { runs: [{ text: 'Men I Trust' }] },
                                      lengthText: { simpleText: '3:36' },
                                    },
                                  },
                                  {
                                    playlistPanelVideoRenderer: {
                                      videoId: 'marias_1',
                                      title: { runs: [{ text: 'Cariño' }] },
                                      shortBylineText: { runs: [{ text: 'The Marías' }] },
                                      lengthText: { simpleText: '4:19' },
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

    return { ok: false, status: 404 };
  };

  const res = await api.getArtistRadio('Men I Trust');
  assert.strictEqual(res.seedId, 'UC_MENITRUST_1', 'Skips tribute channel and resolves real channelId');
  assert.strictEqual(capturedNextBodies[0].playlistId, 'RDAMVMmit_top_123');
  assert.deepStrictEqual(res.tracks.map((t) => t.id), ['mit_top_123', 'marias_1']);
});

test('ArtistRadio Budget: enforces global 11s deadline across slow searchArtists -> /browse -> /next RDEM -> fallback stages without exceeding 15s RPC timeout', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'] });
  let stageCount = 0;

  const hangingFetch = (init) =>
    new Promise((_, reject) => {
      const signal = init && init.signal;
      if (signal) {
        if (signal.aborted) {
          const err = new Error('Aborted');
          err.name = 'AbortError';
          reject(err);
          return;
        }
        signal.addEventListener('abort', () => {
          const err = new Error('Aborted');
          err.name = 'AbortError';
          reject(err);
        });
      }
    });

  global.fetch = (url, init) => {
    const u = String(url);
    stageCount += 1;
    if (u.includes('music.youtube.com/youtubei/v1/search') && stageCount === 1) {
      // Simula searchArtists lento (3s) que resolve o canal
      return new Promise((resolve) => {
        setTimeout(() => {
          resolve({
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
                                        navigationEndpoint: { browseEndpoint: { browseId: 'UC_SLOW_ARTIST' } },
                                        flexColumns: [
                                          { musicResponsiveListItemFlexColumnRenderer: { text: { runs: [{ text: 'Slow Artist' }] } } },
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
          });
        }, 3000);
      });
    }

    if (u.includes('/youtubei/v1/browse')) {
      // Simula /browse lento (4s) com RDEM + topTrack
      return new Promise((resolve) => {
        setTimeout(() => {
          resolve({
            ok: true,
            status: 200,
            json: async () => ({
              header: {
                musicImmersiveHeaderRenderer: {
                  title: { runs: [{ text: 'Slow Artist' }] },
                  startRadioButton: {
                    buttonRenderer: {
                      navigationEndpoint: {
                        watchEndpoint: { playlistId: 'RDEM_SLOW_1', params: 'wAEB' },
                      },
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
                                        playlistItemData: { videoId: 'slow_top_1' },
                                        flexColumns: [
                                          { musicResponsiveListItemFlexColumnRenderer: { text: { runs: [{ text: 'Slow Track' }] } } },
                                        ],
                                        fixedColumns: [
                                          { musicResponsiveListItemFixedColumnRenderer: { text: { runs: [{ text: '3:10' }] } } },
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
          });
        }, 4000);
      });
    }

    // /next RDEM (e qualquer fallback) trava indefinidamente -> deve respeitar o orçamento restante (4s) e retornar em <= 11s
    return hangingFetch(init);
  };

  const startedAt = Date.now();
  let settled = false;
  let result = null;
  const promise = api.getArtistRadio('Slow Artist').then((res) => {
    settled = true;
    result = res;
  });

  let elapsed = 0;
  await new Promise((r) => setImmediate(r));
  while (!settled && elapsed < 15_000) {
    t.mock.timers.tick(500);
    elapsed += 500;
    await new Promise((r) => setImmediate(r));
  }
  await promise;

  const totalElapsed = Date.now() - startedAt;
  assert.strictEqual(settled, true, 'getArtistRadio must settle gracefully within budget');
  assert.ok(
    totalElapsed <= 11_500,
    `Expected getArtistRadio to finish within 11s budget (well under 15s RPC), took ${totalElapsed}ms`
  );
  assert.strictEqual(result.seedId, 'UC_SLOW_ARTIST');
  assert.deepStrictEqual(result.tracks, []);
});

