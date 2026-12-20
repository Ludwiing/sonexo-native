#pragma once
#import <UIKit/UIKit.h>
#import <Foundation/Foundation.h>
// Rust owns the playback and music state. Use these entry points on the main queue.
NSDictionary *SXTrack(void);
NSArray<NSDictionary *> *SXTracks(void);
NSArray<NSDictionary *> *SXSavedTracks(void);
NSArray<NSDictionary *> *SXNeighbors(void);
NSArray<NSNumber *> *SXWeights(void);
void SXSetWeights(NSArray<NSNumber *> *weights);
void SXSelect(NSString *trackID);
void SXSave(NSString *trackID, BOOL save);
void SXSeek(double seconds);
NSInteger SXImportTracks(NSArray<NSDictionary *> *tracks);
NSInteger SXImportSaved(NSArray<NSDictionary *> *tracks);
NSInteger SXImportWebMusic(NSDictionary *music);
NSArray<NSDictionary *> *SXGalaxies(void);
BOOL SXMergeGalaxies(NSArray<NSDictionary *> *incoming);
void SXCheckUpdates(UIViewController *host, BOOL manual);
void SXShowOrbit(UIViewController *host);
void SXShowLyrics(UIViewController *host);
BOOL SXLyricsSelfTest(void);
void SXShowWebLink(UIViewController *host);
void SXResumeWebLink(void);
void SXShowGitHub(UIViewController *host);
void SXResumeGitHub(void);
void SXShowExport(UIViewController *host);
void SXShowMenu(UIViewController *host);
void SXOpenSources(UIViewController *host);
void SXCheckIn(UIViewController *host);
id SXCall(NSString *command, id argument);
void SXVideoTiming(NSMutableDictionary *info);
void SXVideoSeek(double seconds);
void SXVideoClose(void);
void SXVideoStart(id webView, NSString *identifier, NSString *origin);
BOOL SXGitHubSelfTest(void);
BOOL SXUpdatesSelfTest(void);
NSArray<NSDictionary *> *SXPlaylists(void);
NSInteger SXImportPlaylists(NSArray<NSDictionary *> *incoming);
void SXOrbitArt(NSString *url, void (^completion)(UIImage *image));
BOOL SXOrbitSelfTest(void);
BOOL SXWebLinkSelfTest(void);
void SXShowExplore(UIViewController *host);
void SXShowLists(UIViewController *host);
BOOL SXExportSelfTest(void);
BOOL SXExploreSelfTest(void);

void SXShowProfiles(UIViewController *host);
BOOL SXProfilesSelfTest(void);
void SXShowTV(UIViewController *host);
BOOL SXTVSelfTest(void);
void SXShowSpotify(UIViewController *host);
BOOL SXSpotifySelfTest(void);
void SXShowCompare(UIViewController *host);
BOOL SXCompareSelfTest(void);
void SXShowGoogle(UIViewController *host);
BOOL SXGoogleSelfTest(void);
