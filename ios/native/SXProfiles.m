// Portable copies of the local library. No credentials, paths or session URLs.
// Imports are additive, with a preview before any mutation. Never edit a source file.
#import "SXBridge.h"
#import <CommonCrypto/CommonKeyDerivation.h>
#import <Security/Security.h>
#import <UniformTypeIdentifiers/UniformTypeIdentifiers.h>
#import <objc/runtime.h>
#include <string.h>
#include <stdint.h>
#include <math.h>

@interface SXProfilesCrypto : NSObject
+ (NSData *)seal:(NSData *)bytes header:(NSData *)header key:(NSData *)key;
+ (NSData *)open:(NSData *)file key:(NSData *)key;
@end

static const NSUInteger SXLimit=64*1024*1024;
static const unsigned char SXMagic[8]={'S','O','N','E','X','O',0,1};

static NSData *transform(NSData *payload, NSString *password, BOOL encrypt) {
    if (!payload || !password.length || payload.length>SXLimit) return nil;
    NSMutableData *header=[NSMutableData dataWithLength:36];
    if (encrypt) {
        memcpy(header.mutableBytes,SXMagic,8);
        if (SecRandomCopyBytes(kSecRandomDefault,28,(uint8_t *)header.mutableBytes+8)!=errSecSuccess) return nil;
    } else {
        if (payload.length<52 || memcmp(payload.bytes,SXMagic,8)) return nil;
        memcpy(header.mutableBytes,payload.bytes,36);
    }
    NSMutableData *key=[NSMutableData dataWithLength:32];
    NSMutableData *pw=[[password dataUsingEncoding:NSUTF8StringEncoding] mutableCopy];
    if (!pw.length) return nil;
    int status=CCKeyDerivationPBKDF(kCCPBKDF2,pw.bytes,pw.length,(const uint8_t *)header.bytes+8,16,
                                    kCCPRFHmacAlgSHA256,600000,key.mutableBytes,key.length);
    [pw resetBytesInRange:NSMakeRange(0,pw.length)];
    NSData *out=nil;
    if (status==0) out=encrypt?[SXProfilesCrypto seal:payload header:header key:key]:[SXProfilesCrypto open:payload key:key];
    [key resetBytesInRange:NSMakeRange(0,key.length)];
    return out;
}
static NSString *plain(id string, NSUInteger limit) {
    return [string isKindOfClass:NSString.class] && [string length]<=limit &&
        [string rangeOfCharacterFromSet:NSCharacterSet.controlCharacterSet].location==NSNotFound ? string:nil;
}
static BOOL number(id n, double high, BOOL integer) {
    if (![n isKindOfClass:NSNumber.class]) return NO;
    double v=[n doubleValue];
    return v>=0 && v<=high && (!integer || v==floor(v));
}
// Never import file identifiers or network resources, even from authenticated profiles.
static NSDictionary *cleanSong(NSDictionary *t) {
    if (![t isKindOfClass:NSDictionary.class]) return nil;
    NSString *tid=plain(t[@"id"],1024), *artist=plain(t[@"artist"],512), *title=plain(t[@"title"],512);
    if (!tid.length || [tid hasPrefix:@"file:"] || !artist.length || !title.length || [t[@"local"] isEqual:@YES]) return nil;
    NSString *albumID=[t[@"album_id"] isKindOfClass:NSNumber.class]?[t[@"album_id"] stringValue]:plain(t[@"album_id"],18);
    if ([albumID isEqual:@"0"] || ![albumID length] || [albumID rangeOfCharacterFromSet:NSCharacterSet.decimalDigitCharacterSet.invertedSet].location!=NSNotFound) albumID=@"";
    return @{@"id":tid,@"title":title,@"artist":artist,@"album":plain(t[@"album"],512)?:@"",
             @"album_id":albumID,@"album_artist":plain(t[@"album_artist"],512)?:@"",
             @"year":number(t[@"year"],2200,YES)?t[@"year"]:@0,@"number":number(t[@"number"],65535,YES)?t[@"number"]:@0,
             @"duration":number(t[@"duration"],86400,YES)?t[@"duration"]:@0,@"bpm":number(t[@"bpm"],999,NO)?t[@"bpm"]:@0,
             @"external":@YES};
}
static NSDictionary *indexSongs(NSArray *tracks) {
    NSMutableDictionary *index=[NSMutableDictionary dictionary];
    for (NSDictionary *t in tracks) {
        NSDictionary *safe=cleanSong(t);
        if (safe) index[safe[@"id"]]=safe;
    }
    return index;
}
static NSDictionary *snapshot(NSString *name, NSArray *tracks, NSArray *lists, NSArray *maps, NSArray *weights) {
    NSDictionary *catalog=indexSongs(tracks);
    NSMutableDictionary *stats=[NSMutableDictionary dictionary], *keep=[NSMutableDictionary dictionary];
    NSMutableArray *groups=[NSMutableArray array], *galaxies=[NSMutableArray array];
    for (NSDictionary *t in tracks) {
        NSString *tid=t[@"id"];
        if (!tid || !catalog[tid]) continue;
        BOOL saved=[t[@"saved"] boolValue];
        if (!saved && ![t[@"plays"] unsignedIntegerValue]) continue;
        keep[tid]=catalog[tid];
        stats[tid]=@{@"saved":@(saved),@"plays":@(MIN([t[@"plays"] unsignedLongLongValue],UINT32_MAX))};
    }
    for (NSDictionary *p in lists) {
        NSMutableArray *ids=[NSMutableArray array];
        for (NSDictionary *t in p[@"tracks"]) {
            NSString *tid=t[@"id"];
            if (!tid || !catalog[tid]) continue;
            [ids addObject:tid]; keep[tid]=catalog[tid];
        }
        if (ids.count && plain(p[@"title"],240)) [groups addObject:@{@"name":p[@"title"],@"ids":ids}];
    }
    for (NSDictionary *map in maps) {
        NSMutableArray *songs=[NSMutableArray array];
        for (NSString *tid in map[@"tracks"]) if (catalog[tid]) [songs addObject:catalog[tid]];
        if (!songs.count || songs.count!=[map[@"tracks"] count]) continue;
        [galaxies addObject:@{@"name":map[@"name"],@"orbit":map[@"orbit"],@"tracks":songs,@"weights":map[@"weights"],@"scores":map[@"scores"]}];
    }
    return @{@"name":name,@"records":keep.allValues,@"stats":stats,@"lists":groups,@"maps":galaxies,@"weights":weights};
}
static NSDictionary *preview(NSDictionary *profile, NSArray *tracks) {
    if (![profile isKindOfClass:NSDictionary.class]) return nil;
    NSDictionary *stats=profile[@"stats"];
    NSArray *records=profile[@"records"]?:@[], *lists=profile[@"lists"]?:@[], *maps=profile[@"maps"]?:@[];
    if (![stats isKindOfClass:NSDictionary.class] || stats.count>10000 ||
        ![records isKindOfClass:NSArray.class] || records.count>10000 ||
        ![lists isKindOfClass:NSArray.class] || lists.count>256 ||
        ![maps isKindOfClass:NSArray.class] || maps.count>256) return nil;
    NSMutableDictionary *catalog=[indexSongs(tracks) mutableCopy];
    for (id t in records) {
        NSDictionary *safe=cleanSong(t);
        if (safe && !catalog[safe[@"id"]]) catalog[safe[@"id"]]=safe;
    }
    NSMutableArray *saved=[NSMutableArray array], *orbit=[NSMutableArray array], *groups=[NSMutableArray array];
    NSMutableArray *mapsIn=[NSMutableArray array], *mapTracks=[NSMutableArray array];
    NSUInteger missed=0, refs=0;
    for (NSString *tid in stats) {
        NSDictionary *a=stats[tid], *song=catalog[tid];
        if (![a isKindOfClass:NSDictionary.class] || (a[@"plays"] && !number(a[@"plays"],UINT32_MAX,YES))) return nil;
        if (!song) { missed++; continue; }
        if ([a[@"liked"] isEqual:@YES] || [a[@"saved"] isEqual:@YES]) [saved addObject:song];
        if (orbit.count>=5000) return nil;
        [orbit addObject:@{@"track":song,@"plays":a[@"plays"]?:@0,@"liked":@NO}];
    }
    for (NSDictionary *p in lists) {
        if (![p isKindOfClass:NSDictionary.class] || !plain(p[@"name"],240) || ![p[@"ids"] isKindOfClass:NSArray.class] ||
            [p[@"ids"] count]>5000 || (refs+=[p[@"ids"] count])>10000) return nil;
        NSMutableArray *songs=[NSMutableArray array];
        for (id tid in p[@"ids"]) {
            if (!plain(tid,1024)) return nil;
            if (catalog[tid]) [songs addObject:catalog[tid]]; else missed++;
        }
        if (songs.count) [groups addObject:@{@"title":p[@"name"],@"tracks":songs}];
    }
    for (NSDictionary *m in maps) {
        if (![m isKindOfClass:NSDictionary.class] || !plain(m[@"name"],240) || !number(m[@"orbit"],1,YES) ||
            ![m[@"weights"] isKindOfClass:NSArray.class] || [m[@"weights"] count]!=8 ||
            ![m[@"tracks"] isKindOfClass:NSArray.class] || ![m[@"scores"] isKindOfClass:NSArray.class] ||
            [m[@"tracks"] count]!=[m[@"scores"] count] || [m[@"tracks"] count]>1000 ||
            (refs+=[m[@"tracks"] count])>10000) return nil;
        for (id n in m[@"weights"]) if (!number(n,100,YES)) return nil;
        for (id n in m[@"scores"]) if (!number(n,100.000001,NO)) return nil;
        NSMutableArray *songs=[NSMutableArray array];
        for (id t in m[@"tracks"]) {
            NSDictionary *safe=cleanSong(t);
            if (safe) [songs addObject:catalog[safe[@"id"]]?:safe];
        }
        if (!songs.count || songs.count!=[m[@"tracks"] count]) { missed++; continue; }
        [mapTracks addObjectsFromArray:songs];
        [mapsIn addObject:@{@"name":m[@"name"],@"tracks":songs,@"orbit":m[@"orbit"],@"weights":m[@"weights"],@"scores":m[@"scores"]}];
    }
    if (![orbit count] && ![groups count] && ![mapsIn count]) return nil;
    return @{@"name":plain(profile[@"name"],120)?:@"Sonexo",@"web":@{@"version":@1,@"orbit":orbit,@"saved":saved,@"playlists":groups},
             @"maps":mapsIn,@"songs":mapTracks,@"missed":@(missed)};
}
static NSArray *tuple(NSDictionary *song) { return @[song[@"title"],song[@"artist"],song[@"album"]?:@""]; }
static BOOL applyPreview(NSDictionary *plan) {
    if (SXImportWebMusic(plan[@"web"])<0) return NO;
    if (![plan[@"maps"] count]) return YES;
    if (SXImportTracks(plan[@"songs"])<0) return NO;
    NSMutableDictionary *lookup=[NSMutableDictionary dictionary];
    for (NSDictionary *t in SXTracks()) if (![t[@"local"] boolValue]) lookup[tuple(t)]=t[@"id"];
    NSMutableArray *maps=[NSMutableArray array];
    for (NSDictionary *m in plan[@"maps"]) {
        NSMutableArray *ids=[NSMutableArray array];
        for (NSDictionary *t in m[@"tracks"]) {
            NSString *tid=lookup[tuple(t)]; if (!tid) return NO;
            [ids addObject:tid];
        }
        NSMutableDictionary *map=[m mutableCopy]; map[@"tracks"]=ids; [maps addObject:map];
    }
    return SXMergeGalaxies(maps);
}

@interface SXProfiles : NSObject <UIDocumentPickerDelegate>
@property(nonatomic,weak) UIViewController *host;
@property(nonatomic,strong) NSURL *temporary;
@end

static NSData *readProfile(NSURL *url) {
    if (!url.isFileURL) return nil;
    BOOL scoped=[url startAccessingSecurityScopedResource];
    NSFileCoordinator *coordinator=[[NSFileCoordinator alloc] initWithFilePresenter:nil];
    __block NSData *bytes=nil;
    [coordinator coordinateReadingItemAtURL:url options:0 error:NULL byAccessor:^(NSURL *file) {
        NSDictionary *attrs=[NSFileManager.defaultManager attributesOfItemAtPath:file.path error:NULL];
        if (![attrs[NSFileType] isEqual:NSFileTypeRegular] || [attrs[NSFileSize] unsignedLongLongValue]>SXLimit) return;
        NSFileHandle *fh=[NSFileHandle fileHandleForReadingFromURL:file error:NULL];
        bytes=[fh readDataUpToLength:SXLimit+1 error:NULL];
        [fh closeAndReturnError:NULL];
    }];
    if (scoped) [url stopAccessingSecurityScopedResource];
    if (bytes.length<52 || bytes.length>SXLimit || memcmp(bytes.bytes,SXMagic,8)) return nil;
    return bytes;
}
@implementation SXProfiles
- (void)present:(UIViewController *)child { [self present:child finished:nil]; }
- (void)present:(UIViewController *)child finished:(void (^)(void))finished {
    UIViewController *host=self.host;
    UIViewController *old=host.presentedViewController;
    if (!host || (!old && !host.viewIfLoaded.window)) return;
    if (old && old.isBeingDismissed && old.transitionCoordinator) {
        [old.transitionCoordinator animateAlongsideTransition:nil completion:^(id<UIViewControllerTransitionCoordinatorContext> context) {
            if (host.viewIfLoaded.window && !host.presentedViewController) [host presentViewController:child animated:YES completion:finished];
        }];
    } else if (!old) [host presentViewController:child animated:YES completion:finished];
    else if ([old isKindOfClass:UIAlertController.class] || [old isKindOfClass:UIDocumentPickerViewController.class]) [old dismissViewControllerAnimated:YES completion:^{
        if (host.viewIfLoaded.window && !host.presentedViewController) [host presentViewController:child animated:YES completion:finished];
    }];
}
- (void)message:(NSString *)s {
    UIAlertController *a=[UIAlertController alertControllerWithTitle:@"Perfil portátil" message:s preferredStyle:UIAlertControllerStyleAlert];
    [a addAction:[UIAlertAction actionWithTitle:@"Listo" style:UIAlertActionStyleCancel handler:nil]];
    [self present:a];
}
- (void)choose {
    UIAlertController *a=[UIAlertController alertControllerWithTitle:@"Perfil portátil" message:@"Intercambia una copia cifrada con Sonexo Desktop. Incluye guardados, recuentos, listas y galaxias compatibles. No incluye grabaciones, canciones locales, contraseñas ni sesiones." preferredStyle:UIAlertControllerStyleAlert];
    [a addAction:[UIAlertAction actionWithTitle:@"Crear una copia" style:UIAlertActionStyleDefault handler:^(UIAlertAction *_){
        [self passwordFor:nil];
    }]];
    [a addAction:[UIAlertAction actionWithTitle:@"Abrir una copia" style:UIAlertActionStyleDefault handler:^(UIAlertAction *_){
        UIDocumentPickerViewController *picker=[[UIDocumentPickerViewController alloc] initForOpeningContentTypes:@[UTTypeData] asCopy:NO];
        picker.delegate=self; picker.allowsMultipleSelection=NO;
        [self present:picker];
    }]];
    [a addAction:[UIAlertAction actionWithTitle:@"Cancelar" style:UIAlertActionStyleCancel handler:nil]];
    [self present:a];
}
- (void)clean {
    if (self.temporary) [NSFileManager.defaultManager removeItemAtURL:self.temporary error:NULL];
    self.temporary=nil;
}
- (void)documentPickerWasCancelled:(UIDocumentPickerViewController *)controller { [self clean]; }
- (void)documentPicker:(UIDocumentPickerViewController *)controller didPickDocumentsAtURLs:(NSArray<NSURL *> *)urls {
    if (self.temporary) { [self clean]; return; }
    NSURL *file=urls.firstObject;
    if (file && [file.pathExtension.lowercaseString isEqual:@"sonexo-profile"]) [self passwordFor:file];
    else [self message:@"Elige un archivo con extensión .sonexo-profile."];
}
- (void)passwordFor:(NSURL *)file {
    BOOL creating=!file;
    UIAlertController *a=[UIAlertController alertControllerWithTitle:creating?@"Nueva copia cifrada":@"Abrir copia local"
        message:creating?@"Elige una contraseña larga y única. Guárdala aparte. No se puede recuperar si la pierdes.":@"La contraseña se usa solo en este dispositivo. Podrás revisar el contenido antes de combinarlo."
        preferredStyle:UIAlertControllerStyleAlert];
    if (creating) [a addTextFieldWithConfigurationHandler:^(UITextField *t){ t.placeholder=@"Nombre del perfil"; t.text=@"Mi música"; }];
    for (NSInteger i=0;i<(creating?2:1);++i) [a addTextFieldWithConfigurationHandler:^(UITextField *t){
        t.placeholder=i?@"Repetir contraseña":@"Contraseña"; t.secureTextEntry=YES;
        t.autocorrectionType=UITextAutocorrectionTypeNo; t.autocapitalizationType=UITextAutocapitalizationTypeNone;
    }];
    __weak UIAlertController *weak=a;
    [a addAction:[UIAlertAction actionWithTitle:creating?@"Guardar una copia":@"Revisar" style:UIAlertActionStyleDefault handler:^(UIAlertAction *_){
        NSArray<UITextField *> *fields=weak.textFields;
        NSString *pw=[fields[creating?1:0].text copy], *name=creating?plain(fields[0].text,120):nil;
        BOOL valid=pw.length>0 && (!creating || (name.length && [pw isEqual:fields.lastObject.text]));
        for (UITextField *f in fields) f.text=@"";
        if (!valid) { [self message:@"Revisa el nombre y la contraseña. Si creas una copia, ambas contraseñas deben coincidir."]; return; }
        [self process:file name:name password:pw];
    }]];
    [a addAction:[UIAlertAction actionWithTitle:@"Cancelar" style:UIAlertActionStyleCancel handler:nil]];
    [self present:a];
}
- (void)process:(NSURL *)url name:(NSString *)name password:(NSString *)password {
    NSArray *catalog=SXTracks();
    NSDictionary *profile=url?nil:snapshot(name,catalog,SXPlaylists(),SXGalaxies(),SXWeights());
    if (!url && !preview(profile,catalog)) { [self message:@"No hay datos portátiles o la biblioteca supera los límites admitidos."]; return; }
    UIAlertController *progress=[UIAlertController alertControllerWithTitle:@"Perfil portátil" message:@"Procesando en este dispositivo…" preferredStyle:UIAlertControllerStyleAlert];
    [self present:progress finished:^{
        dispatch_async(dispatch_get_global_queue(QOS_CLASS_USER_INITIATED,0),^{
            @autoreleasepool {
                NSData *input=url?readProfile(url):[NSJSONSerialization dataWithJSONObject:profile options:0 error:NULL];
                NSData *out=transform(input,password,!url);
                NSDictionary *plan=(url && out)?preview([NSJSONSerialization JSONObjectWithData:out options:0 error:NULL],catalog):nil;
                dispatch_async(dispatch_get_main_queue(),^{
                    [progress dismissViewControllerAnimated:YES completion:^{
                        if (!self.host.viewIfLoaded.window || self.host.presentedViewController) return;
                        if (!out || (url && !plan)) [self message:@"Contraseña incorrecta, archivo dañado, vacío o incompatible. Comprueba que no supere 64 MiB."];
                        else if (url) [self review:plan];
                        else [self save:out];
                    }];
                });
            }
        });
    }];
}
- (void)save:(NSData *)data {
    NSString *file=[NSString stringWithFormat:@"iSonexo-%@.sonexo-profile",NSUUID.UUID.UUIDString];
    NSURL *url=[[NSURL fileURLWithPath:NSTemporaryDirectory() isDirectory:YES] URLByAppendingPathComponent:file];
    if (![data writeToURL:url options:NSDataWritingWithoutOverwriting|NSDataWritingFileProtectionComplete error:NULL]) {
        [self message:@"No hay espacio para preparar la copia cifrada."]; return;
    }
    self.temporary=url;
    UIDocumentPickerViewController *picker=[[UIDocumentPickerViewController alloc] initForExportingURLs:@[url] asCopy:YES];
    picker.delegate=self; [self present:picker];
}
- (void)review:(NSDictionary *)plan {
    NSDictionary *web=plan[@"web"];
    NSString *message=[NSString stringWithFormat:@"%@\n%lu guardados · %lu recuentos · %lu listas · %lu galaxias\n%lu referencias sin resolver.\n\nSe añadirán los datos compatibles sin borrar tu música ni reemplazar los ajustes. Los recuentos conservarán el máximo. Si activaste la sincronización de GitHub, también podrá incluir estos cambios.",plan[@"name"],(unsigned long)[web[@"saved"] count],(unsigned long)[web[@"orbit"] count],(unsigned long)[web[@"playlists"] count],(unsigned long)[plan[@"maps"] count],(unsigned long)[plan[@"missed"] unsignedIntegerValue]];
    UIAlertController *a=[UIAlertController alertControllerWithTitle:@"¿Combinar con tu biblioteca?" message:message preferredStyle:UIAlertControllerStyleAlert];
    [a addAction:[UIAlertAction actionWithTitle:@"Cancelar" style:UIAlertActionStyleCancel handler:nil]];
    [a addAction:[UIAlertAction actionWithTitle:@"Combinar" style:UIAlertActionStyleDefault handler:^(UIAlertAction *_){
        [self message:applyPreview(plan)?@"Se combinó la música disponible. El archivo original sigue intacto.":@"No se guardaron todos los cambios. Revisa los datos que se incorporaron antes de volver a intentarlo."];
    }]];
    [self present:a];
}
@end

void SXShowProfiles(UIViewController *host) {
    if (!host || host.presentedViewController) return;
    SXProfiles *tool=[SXProfiles new]; tool.host=host;
    static char key;
    objc_setAssociatedObject(host,&key,tool,OBJC_ASSOCIATION_RETAIN_NONATOMIC);
    [tool choose];
}
BOOL SXProfilesSelfTest(void) {
    // Cross-implementation reference. Header salt 00..0f and nonce 00..0b.
    NSData *vector=[[NSData alloc] initWithBase64EncodedString:@"U09ORVhPAAEAAQIDBAUGBwgJCgsMDQ4PAAECAwQFBgcICQoLOzixioNGiFtRPZMYeTTgOCejkcnfgME//KA4u62cPF7SF2Q76LbHOwpkJME8Sl2fCyHt8cNNGS6JPZFuAylWed0=" options:0];
    NSData *json=transform(vector,@"Música",NO);
    if (!json || ![[NSJSONSerialization JSONObjectWithData:json options:0 error:NULL][@"name"] isEqual:@"Prueba"]) return NO;
    NSMutableData *bad=[vector mutableCopy];
    ((uint8_t *)bad.mutableBytes)[36]^=1;
    if (transform(bad,@"Música",NO) || transform(vector,@"otra",NO)) return NO;
    NSDictionary *song=@{@"id":@"sun",@"artist":@"A",@"title":@"Tema",@"album":@"B",@"saved":@YES,@"plays":@5,@"preview":@"secret"};
    NSDictionary *copy=snapshot(@"Demo",@[song,@{@"id":@"file:x",@"local":@YES,@"saved":@YES}],@[@{@"title":@"Lista",@"tracks":@[song]}],@[],@[@1,@2,@3,@4,@5,@6,@7,@8]);
    if ([copy[@"records"] count]!=1 || [copy[@"records"] firstObject][@"preview"]) return NO;
    NSData *plainJSON=[NSJSONSerialization dataWithJSONObject:copy options:0 error:NULL];
    NSData *sealed=transform(plainJSON,@"Test",YES);
    if (!sealed || ![transform(sealed,@"Test",NO) isEqual:plainJSON]) return NO;
    NSDictionary *plan=preview(copy,@[]);
    return [plan[@"web"][@"saved"] count]==1 && [plan[@"web"][@"playlists"] count]==1;
}
