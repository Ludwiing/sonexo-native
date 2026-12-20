#import "SXBridge.h"
extern NSString *SXDispatch(NSString *command, NSString *argument);
id SXCall(NSString *command, id arg) {
    NSCAssert(NSThread.isMainThread, @"iSonexo's Rust model is main-thread only");
    NSData *d = [NSJSONSerialization dataWithJSONObject:arg ?: NSNull.null options:NSJSONWritingFragmentsAllowed error:nil];
    if (!d) return nil;
    NSString *s=SXDispatch(command, [[NSString alloc] initWithData:d encoding:NSUTF8StringEncoding]);
    NSData *reply=[s dataUsingEncoding:NSUTF8StringEncoding];
    if (!reply) return nil;
    id result=[NSJSONSerialization JSONObjectWithData:reply options:NSJSONReadingFragmentsAllowed error:nil];
    return result==NSNull.null ? nil : result;
}
NSDictionary *SXTrack(void){
    NSMutableDictionary *track=[SXCall(@"current",nil) mutableCopy];
    if([track[@"video"] boolValue]) SXVideoTiming(track);
    return track ?: @{};
}
NSArray<NSDictionary *> *SXTracks(void){return SXCall(@"all",nil) ?: @[];}
NSArray<NSDictionary *> *SXSavedTracks(void){return SXCall(@"saved",nil) ?: @[];}
NSArray<NSDictionary *> *SXNeighbors(void){return SXCall(@"neighbors",nil) ?: @[];}
NSArray<NSDictionary *> *SXPlaylists(void){return SXCall(@"lists",nil) ?: @[];}
NSArray<NSNumber *> *SXWeights(void){return SXCall(@"weights",nil) ?: @[];}
void SXSetWeights(NSArray<NSNumber *> *weights){SXCall(@"setWeights", weights);}
void SXSelect(NSString *trackID){SXCall(@"select",trackID);}
void SXSave(NSString *trackID, BOOL save){if (trackID) SXCall(@"save",@{@"id":trackID,@"save":@(save)});}
void SXSeek(double seconds){
    if(!isfinite(seconds)||seconds<0)return;
    if([SXTrack()[@"video"] boolValue]) SXVideoSeek(seconds);
    else SXCall(@"seek",@(seconds));
}
static NSInteger importResult(NSString *op,id value){
    id n=SXCall(op,value);
    return [n isKindOfClass:NSNumber.class] ? [n integerValue] : -1;
}
NSInteger SXImportWebMusic(NSDictionary *music){return importResult(@"web",music);}
NSInteger SXImportTracks(NSArray<NSDictionary *> *tracks){return importResult(@"tracksIn",tracks);}
NSInteger SXImportSaved(NSArray<NSDictionary *> *tracks){return importResult(@"savedIn",tracks);}
NSInteger SXImportPlaylists(NSArray<NSDictionary *> *incoming){return importResult(@"listsIn",incoming);}
void SXCheckIn(UIViewController *host){
#if TARGET_OS_SIMULATOR
    if ([NSProcessInfo.processInfo.arguments containsObject:@"-iSonexoSmoke"]) {
        NSURL *folder=[NSFileManager.defaultManager URLsForDirectory:NSDocumentDirectory inDomains:NSUserDomainMask].firstObject;
        if([NSFileManager.defaultManager fileExistsAtPath:[folder URLByAppendingPathComponent:@"SmokePassed.txt"].path]){
            extern void SXExerciseUI(UIViewController *);
            SXExerciseUI(host);
        }
        return;
    }
#endif
    dispatch_async(dispatch_get_main_queue(), ^{
        if ([SXCall(@"options",nil)[@"offline"] boolValue]) return;
        SXResumeWebLink();
        SXResumeGitHub();
        SXCheckUpdates(host,NO);
    });
}
BOOL SXSelfTests(void){
#define SXTEST(fn) do { if(!(fn())){NSLog(@"Failed %s", #fn); return NO;} NSLog(@"Passed %s", #fn); }while(0)
    SXTEST(SXLyricsSelfTest);
    SXTEST(SXUpdatesSelfTest);
    SXTEST(SXOrbitSelfTest);
    SXTEST(SXWebLinkSelfTest);
    SXTEST(SXGitHubSelfTest);
    SXTEST(SXExportSelfTest);
    SXTEST(SXExploreSelfTest);
    SXTEST(SXCompareSelfTest);
    SXTEST(SXSpotifySelfTest);
    SXTEST(SXTVSelfTest);
    SXTEST(SXProfilesSelfTest);
    SXTEST(SXGoogleSelfTest);
#undef SXTEST
    return SXTrack()[@"id"]!=nil && SXWeights().count==8 && [SXCall(@"options",nil) isKindOfClass:NSDictionary.class];
}
