// Detection runs on foreground entry. Only the user's action starts transfer.
// The installed identifier may have a signing-team suffix, the source never does.
#import "SXBridge.h"
#import <CommonCrypto/CommonDigest.h>
#import <TargetConditionals.h>

static NSString *const SXChannel = @"https://raw.githubusercontent.com/Ludwiing/sonexo-native/ios-channel/";
static NSString *const SXAppID = @"app.sonexo.ludwiing.isonexo";
static NSString *const SXOptOut = @"iSonexo.disableUpdateChecks";
static NSString *const SXLast = @"iSonexo.lastChannelCheck";
static BOOL checking, downloading;

static NSString *FeedURL(void) { return [SXChannel stringByAppendingString:@"apps.json"]; }
static NSString *Current(void) {
    return [NSBundle.mainBundle objectForInfoDictionaryKey:@"CFBundleShortVersionString"] ?: @"";
}
static BOOL Matches(id s, NSString *pattern) {
    return [s isKindOfClass:NSString.class] && [s length] <= 64 &&
        [s rangeOfString:pattern options:NSRegularExpressionSearch].location == 0;
}
static BOOL Version(id value) {
    return Matches(value, @"\\A(0|[1-9][0-9]{0,5})(\\.(0|[1-9][0-9]{0,5})){2}\\z");
}
static BOOL Newer(NSString *version, NSString *installed) {
    return Version(version) && Version(installed) &&
        [version compare:installed options:NSNumericSearch] == NSOrderedDescending;
}
static NSString *Digest(NSData *data) {
    unsigned char digest[CC_SHA256_DIGEST_LENGTH];
    CC_SHA256(data.bytes, (CC_LONG)data.length, digest);
    NSMutableString *hex = [NSMutableString stringWithCapacity:64];
    for (NSUInteger i = 0; i < sizeof(digest); ++i) [hex appendFormat:@"%02x", digest[i]];
    return hex;
}

// Never pass a URL or command supplied by an arbitrary feed to a-Shell.
// BariStore validates versions[].sha256 again on its own download.
static NSString *EncodePart(NSString *s) {
    NSString *part = [[s dataUsingEncoding:NSUTF8StringEncoding] base64EncodedStringWithOptions:0];
    return [[[part stringByReplacingOccurrencesOfString:@"+" withString:@"-"]
        stringByReplacingOccurrencesOfString:@"/" withString:@"_"]
        stringByReplacingOccurrencesOfString:@"=" withString:@""];
}
static NSURL *StoreLink(NSString *scheme) {
    return [NSURL URLWithString:[NSString stringWithFormat:@"%@://baristore%%20open%%20sourceapp.%@.%@",
        scheme, EncodePart(FeedURL()), EncodePart(SXAppID)]];
}
static NSDictionary *ParseFeed(id feed) {
    if (![feed isKindOfClass:NSDictionary.class] || ![feed[@"apps"] isKindOfClass:NSArray.class] ||
        [feed[@"apps"] count] != 1) return nil;
    NSDictionary *app = [feed[@"apps"] firstObject];
    if (![app isKindOfClass:NSDictionary.class] || ![SXAppID isEqual:app[@"bundleIdentifier"]] ||
        ![app[@"versions"] isKindOfClass:NSArray.class]) return nil;
    NSDictionary *v = [app[@"versions"] firstObject];
    if (![v isKindOfClass:NSDictionary.class] || !Version(v[@"version"]) ||
        !Matches(v[@"minOSVersion"], @"\\A[0-9]{1,6}(\\.[0-9]{1,6}){0,2}\\z") ||
        !Matches(v[@"sha256"], @"\\A[0-9a-f]{64}\\z")) return nil;
    NSString *url = [NSString stringWithFormat:@"%@iSonexo-%@.ipa", SXChannel, v[@"version"]];
    NSNumber *size = v[@"size"];
    if (![url isEqual:v[@"downloadURL"]] || ![size isKindOfClass:NSNumber.class] ||
        !Matches(size.stringValue, @"\\A[1-9][0-9]{0,7}\\z") || size.integerValue > 64*1024*1024) return nil;
    return v;
}
static NSURLSession *ChannelSession(void) {
    static NSURLSession *session;
    static dispatch_once_t once;
    dispatch_once(&once, ^{
        NSURLSessionConfiguration *cfg = [NSURLSessionConfiguration ephemeralSessionConfiguration];
        cfg.HTTPShouldSetCookies = NO;
        cfg.URLCache = nil;
        cfg.URLCredentialStorage = nil;
        cfg.timeoutIntervalForRequest = 20;
        cfg.timeoutIntervalForResource = 120;
        session = [NSURLSession sessionWithConfiguration:cfg];
    });
    return session;
}
static BOOL ValidHTTP(NSURLResponse *r, NSString *url) {
    return [r isKindOfClass:NSHTTPURLResponse.class] && [(NSHTTPURLResponse *)r statusCode] == 200 &&
           [url isEqualToString:r.URL.absoluteString];
}
static UIViewController *Presenter(UIViewController *host) {
    if (UIApplication.sharedApplication.applicationState != UIApplicationStateActive) return nil;
    UIViewController *top = host.viewIfLoaded.window.rootViewController ?: host;
    while (top.presentedViewController) top = top.presentedViewController;
    if (!top.viewIfLoaded.window || top.isBeingDismissed || [top isKindOfClass:UIAlertController.class]) return nil;
    return top;
}
static void Notice(UIViewController *host, NSString *title, NSString *message) {
    UIAlertController *a = [UIAlertController alertControllerWithTitle:title message:message preferredStyle:UIAlertControllerStyleAlert];
    [a addAction:[UIAlertAction actionWithTitle:@"Aceptar" style:UIAlertActionStyleCancel handler:nil]];
    [Presenter(host) presentViewController:a animated:YES completion:nil];
}
static void OpenStore(UIViewController *host, NSURL *verifiedIPA) {
    // openURL needs no canOpenURL scheme whitelist. Prefer a-Shell mini, then full.
    [UIApplication.sharedApplication openURL:StoreLink(@"ashellmini") options:@{} completionHandler:^(BOOL ok) {
        if (ok) return;
        [UIApplication.sharedApplication openURL:StoreLink(@"ashellplus") options:@{} completionHandler:^(BOOL opened) {
            if (opened) return;
            UIAlertController *a = [UIAlertController alertControllerWithTitle:@"IPA verificado"
                message:@"No se pudo abrir a-Shell. Guarda el archivo en Archivos para instalarlo con tu firma habitual."
                preferredStyle:UIAlertControllerStyleAlert];
            [a addAction:[UIAlertAction actionWithTitle:@"Guardar IPA" style:UIAlertActionStyleDefault handler:^(UIAlertAction *action) {
                UIDocumentPickerViewController *picker = [[UIDocumentPickerViewController alloc] initForExportingURLs:@[verifiedIPA] asCopy:YES];
                [host presentViewController:picker animated:YES completion:nil];
            }]];
            [a addAction:[UIAlertAction actionWithTitle:@"Cerrar" style:UIAlertActionStyleCancel handler:nil]];
            [Presenter(host) presentViewController:a animated:YES completion:nil];
        }];
    }];
}
// A release can be staged on an unmetered connection. Never sign it here.
static NSString *const SXManualOnly=@"iSonexo.noAutoDownload";
static NSURL *Candidate(NSDictionary *item){
    NSURL *cache=[NSFileManager.defaultManager URLsForDirectory:NSCachesDirectory inDomains:NSUserDomainMask].firstObject;
    return [cache URLByAppendingPathComponent:[item[@"downloadURL"] lastPathComponent]];
}
static BOOL Verify(NSURL *url,NSDictionary *item){
    NSNumber *length=nil;
    if(![url getResourceValue:&length forKey:NSURLFileSizeKey error:nil] || ![length isEqual:item[@"size"]])return NO;
    NSData *bytes=[NSData dataWithContentsOfURL:url options:NSDataReadingMappedIfSafe error:nil];
    return bytes && [Digest(bytes) isEqualToString:item[@"sha256"]];
}
static void Stage(NSDictionary *v,void (^finish)(BOOL)){
    NSURL *dest=Candidate(v);
    if(Verify(dest,v)){finish(YES);return;}
    NSMutableURLRequest *req=[NSMutableURLRequest requestWithURL:[NSURL URLWithString:v[@"downloadURL"]]];
    req.allowsCellularAccess=NO;
    req.allowsConstrainedNetworkAccess=NO;
    req.allowsExpensiveNetworkAccess=NO;
    [[ChannelSession() downloadTaskWithRequest:req completionHandler:^(NSURL *file,NSURLResponse *r,NSError *e){
        BOOL ok=NO;
        if(!e && ValidHTTP(r,v[@"downloadURL"]) && Verify(file,v)) {
            NSData *bytes=[NSData dataWithContentsOfURL:file options:NSDataReadingMappedIfSafe error:nil];
            ok=bytes && [bytes writeToURL:dest options:NSDataWritingAtomic error:nil];
        }
        dispatch_async(dispatch_get_main_queue(),^{finish(ok);});
    }] resume];
}
static void Transfer(UIViewController *host, NSDictionary *v) {
    UIViewController *presenter = Presenter(host);
    if (downloading || !presenter) return;
    if ([v[@"staged"] boolValue] && Verify(Candidate(v),v)) { OpenStore(presenter,Candidate(v));return; }
    downloading = YES;
    NSString *url = v[@"downloadURL"];
    UIAlertController *progress = [UIAlertController alertControllerWithTitle:@"Comprobando el IPA…"
        message:@"Se verifican el tamaño y la suma SHA-256 antes de abrir BariStore." preferredStyle:UIAlertControllerStyleAlert];
    __weak UIAlertController *weakProgress = progress;
    NSURLSessionDownloadTask *task = [ChannelSession() downloadTaskWithURL:[NSURL URLWithString:url]
        completionHandler:^(NSURL *file, NSURLResponse *response, NSError *error) {
            NSURL *saved = nil;
            NSNumber *length = nil;
            if (!error && ValidHTTP(response, url) && [file getResourceValue:&length forKey:NSURLFileSizeKey error:nil]
                    && [length isEqualToNumber:v[@"size"]]) {
                NSData *bytes = [NSData dataWithContentsOfURL:file options:NSDataReadingMappedIfSafe error:nil];
                if (bytes && [Digest(bytes) isEqualToString:v[@"sha256"]]) {
                    NSURL *cache = [NSFileManager.defaultManager URLsForDirectory:NSCachesDirectory inDomains:NSUserDomainMask].firstObject;
                    NSURL *dest = [cache URLByAppendingPathComponent:[url lastPathComponent]];
                    if (dest && [bytes writeToURL:dest options:NSDataWritingAtomic error:nil]) saved = dest;
                }
            }
            dispatch_async(dispatch_get_main_queue(), ^{
                downloading = NO;
                UIAlertController *active = weakProgress;
                if (!active || active.isBeingDismissed || error.code == NSURLErrorCancelled) return;
                [active dismissViewControllerAnimated:YES completion:^{
                    if (saved && Presenter(presenter)) OpenStore(presenter, saved);
                    else if (!saved) Notice(presenter, @"Actualización detenida",
                        error ? @"No se pudo descargar el archivo. Comprueba la conexión y vuelve a intentarlo." :
                        @"No se pudo verificar o guardar el IPA. La instalación actual se conserva.");
                }];
            });
        }];
    [progress addAction:[UIAlertAction actionWithTitle:@"Cancelar" style:UIAlertActionStyleCancel handler:^(UIAlertAction *a) {
        [task cancel];
    }]];
    [presenter presentViewController:progress animated:YES completion:^{ [task resume]; }];
}
static void ShowResult(UIViewController *host, NSDictionary *v, BOOL manual) {
    if (!manual && (!v || !Newer(v[@"version"], Current()) || host.presentedViewController)) return;
    UIViewController *presenter = Presenter(host);
    if (!presenter) return;
    BOOL update = Newer(v[@"version"], Current());
    BOOL compatible = v && [UIDevice.currentDevice.systemVersion compare:v[@"minOSVersion"] options:NSNumericSearch] != NSOrderedAscending;
    NSString *title = [NSString stringWithFormat:@"iSonexo %@", Current()];
    NSString *message = @"No se pudo verificar el canal de versiones. Vuelve a intentarlo más tarde.";
    if (v && !update) message = @"Tienes la versión más reciente del canal estable.";
    if (update && !compatible)
        message = [NSString stringWithFormat:@"La versión %@ requiere iOS o iPadOS %@ o posterior.", v[@"version"], v[@"minOSVersion"]];
    if (update && compatible) {
        title = [NSString stringWithFormat:@"iSonexo %@ disponible", v[@"version"]];
        NSString *notes = [v[@"localizedDescription"] isKindOfClass:NSString.class] ? v[@"localizedDescription"] : @"";
        if (notes.length > 360) notes = [[notes substringToIndex:360] stringByAppendingString:@"…"];
        if([v[@"staged"] boolValue]) message=[NSString stringWithFormat:@"%@\n\nDescarga verificada. Conecta la VPN local y confirma en BariStore con tu cuenta habitual. BariStore descargará su propia copia.",notes];
        else message = [NSString stringWithFormat:@"%@\n\nSe verificará el IPA (%.1f MB). Conecta la VPN local y confirma el cambio en BariStore con tu cuenta habitual. BariStore volverá a descargar el archivo.", notes, [v[@"size"] doubleValue]/1e6];
    }
    UIAlertController *a = [UIAlertController alertControllerWithTitle:title message:message preferredStyle:UIAlertControllerStyleAlert];
    if (update && compatible) {
        [a addAction:[UIAlertAction actionWithTitle:@"Actualizar con BariStore" style:UIAlertActionStyleDefault handler:^(UIAlertAction *action) {
            dispatch_after(dispatch_time(DISPATCH_TIME_NOW, 400 * NSEC_PER_MSEC), dispatch_get_main_queue(), ^{
                Transfer(presenter, v);
            });
        }]];
    }
    if (manual) {
        BOOL manualFiles=[NSUserDefaults.standardUserDefaults boolForKey:SXManualOnly];
        [a addAction:[UIAlertAction actionWithTitle:manualFiles ? @"Descargar por Wi-Fi" : @"Desactivar descarga automática"
          style:UIAlertActionStyleDefault handler:^(UIAlertAction *action){
            [NSUserDefaults.standardUserDefaults setBool:!manualFiles forKey:SXManualOnly];
        }]];
        BOOL disabled = [NSUserDefaults.standardUserDefaults boolForKey:SXOptOut];
        [a addAction:[UIAlertAction actionWithTitle:disabled ? @"Activar búsqueda automática" : @"Desactivar búsqueda automática"
            style:UIAlertActionStyleDefault handler:^(UIAlertAction *action) {
                [NSUserDefaults.standardUserDefaults setBool:!disabled forKey:SXOptOut];
            }]];
        [a addAction:[UIAlertAction actionWithTitle:@"Copiar fuente de BariStore" style:UIAlertActionStyleDefault handler:^(UIAlertAction *action) {
            UIPasteboard.generalPasteboard.string = FeedURL();
        }]];
    }
    [a addAction:[UIAlertAction actionWithTitle:update ? @"Más tarde" : @"Cerrar" style:UIAlertActionStyleCancel handler:nil]];
    [presenter presentViewController:a animated:YES completion:nil];
}

void SXCheckUpdates(UIViewController *host, BOOL manual) {
    if (!host) return;
#if TARGET_OS_SIMULATOR
    if (!manual) return;
#endif
    NSUserDefaults *prefs = NSUserDefaults.standardUserDefaults;
    NSTimeInterval now = NSDate.date.timeIntervalSince1970;
    NSTimeInterval delta = now - [prefs doubleForKey:SXLast];
    if (!manual && ([prefs boolForKey:SXOptOut] || (delta >= 0 && delta < 43200))) return;
    if (checking || downloading) {
        if (manual) Notice(host, @"Actualizaciones", @"Ya hay una comprobación en curso.");
        return;
    }
    checking = YES;
    __weak UIViewController *weakHost = host;
    [[ChannelSession() dataTaskWithURL:[NSURL URLWithString:FeedURL()] completionHandler:^(NSData *data, NSURLResponse *response, NSError *error) {
        NSDictionary *item = nil;
        if (!error && ValidHTTP(response, FeedURL()) && data.length && data.length <= 256 * 1024)
            item = ParseFeed([NSJSONSerialization JSONObjectWithData:data options:0 error:nil]);
        dispatch_async(dispatch_get_main_queue(), ^{
            checking = NO;
            // Retry a failed lookup after 15 minutes on the next foreground event.
            [prefs setDouble:item ? now : now - 43200 + 900 forKey:SXLast];
            if(!manual && Newer(item[@"version"],Current()) &&
               ![prefs boolForKey:SXManualOnly] && ![prefs boolForKey:SXOptOut] &&
               ![SXCall(@"options",nil)[@"offline"] boolValue] &&
               [UIDevice.currentDevice.systemVersion compare:item[@"minOSVersion"] options:NSNumericSearch]!=NSOrderedAscending){
                checking=YES;
                Stage(item,^(BOOL ok){
                    checking=NO;
                    NSMutableDictionary *choice=item.mutableCopy;
                    choice[@"staged"]=@(ok);
                    ShowResult(weakHost,choice,NO);
                });
            } else ShowResult(weakHost, item, manual);
        });
    }] resume];
}

BOOL SXUpdatesSelfTest(void) {
    NSString *sample = Digest([@"abc" dataUsingEncoding:NSUTF8StringEncoding]);
    if (![sample isEqual:@"ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad"] ||
          !Newer(@"0.10.0", @"0.9.16") || Newer(@"0.6.0", @"0.6.0") ||
          Newer(@"0.5.16", @"0.6.0") || Version(@"0.7.0/ipa") || !StoreLink(@"ashellmini")) return NO;
    NSMutableDictionary *row = [@{@"version":@"0.6.0", @"sha256":sample, @"size":@3, @"minOSVersion":@"16.0",
        @"downloadURL":[SXChannel stringByAppendingString:@"iSonexo-0.6.0.ipa"]} mutableCopy];
    NSDictionary *feed = @{@"apps":@[@{@"bundleIdentifier":SXAppID, @"versions":@[row]}]};
    if (!ParseFeed(feed) || ParseFeed(@{@"apps":@[NSNull.null]})) return NO;
    row[@"sha256"] = NSNull.null;
    if (ParseFeed(feed)) return NO;
    row[@"sha256"] = sample;
    row[@"downloadURL"] = @"https://invalid.invalid/fake.ipa";
    return ParseFeed(feed) == nil;
}
