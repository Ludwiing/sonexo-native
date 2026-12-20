// sonexo.app's read-only desktop broker. Safari handles all sign-in and consent.
#import "SXBridge.h"
#import <Security/Security.h>
#import <CommonCrypto/CommonDigest.h>
#import <SafariServices/SafariServices.h>
#import <arpa/inet.h>
#import <sys/socket.h>
#import <poll.h>
#import <unistd.h>
#import <fcntl.h>
#import <string.h>

static NSString *const SXWRoot = @"https://www.sonexo.app/api/desktop/";
static NSString *const SXWAuto = @"SXWeb.ReadWhileActive";
static NSString *const SXWOwner = @"SXWeb.OwnerDigest";
static NSString *const SXWTime = @"SXWeb.LastSuccessfulRead";
static NSString *const SXWDevice = @"SXWeb.DeviceKey";

static NSString *SXWEncode(NSData *d) {
    return [[[[d base64EncodedStringWithOptions:0] stringByReplacingOccurrencesOfString:@"+" withString:@"-"]
        stringByReplacingOccurrencesOfString:@"/" withString:@"_"] stringByReplacingOccurrencesOfString:@"=" withString:@""];
}
static NSString *SXWRandom(void) {
    uint8_t b[32];
    if (SecRandomCopyBytes(kSecRandomDefault, sizeof b, b) != errSecSuccess) return nil;
    return SXWEncode([NSData dataWithBytes:b length:sizeof b]);
}
static NSString *SXWHash(NSString *s) {
    NSData *bytes = [s dataUsingEncoding:NSUTF8StringEncoding];
    uint8_t digest[CC_SHA256_DIGEST_LENGTH];
    CC_SHA256(bytes.bytes, (CC_LONG)bytes.length, digest);
    return SXWEncode([NSData dataWithBytes:digest length:sizeof digest]);
}
static BOOL SXWOpaque(id v) {
    if (![v isKindOfClass:NSString.class] || [v length] != 43) return NO;
    NSString *raw = [[[v stringByReplacingOccurrencesOfString:@"-" withString:@"+"]
        stringByReplacingOccurrencesOfString:@"_" withString:@"/"] stringByAppendingString:@"="];
    NSData *d = [[NSData alloc] initWithBase64EncodedString:raw options:0];
    return d.length == 32 && [SXWEncode(d) isEqualToString:v];
}
static BOOL SXWInteger(id n, NSInteger min, NSInteger max) {
    if (![n isKindOfClass:NSNumber.class] || CFGetTypeID((__bridge CFTypeRef)n) == CFBooleanGetTypeID()) return NO;
    NSInteger i = [n integerValue];
    return i >= min && i <= max && [n doubleValue] == (double)i;
}

// Random, installation-local slot. Authenticated tokens stay outside user defaults,
// iCloud and library exports. Updates replace the previous token atomically.
static NSDictionary *SXWQuery(NSString *slot) {
    return @{(__bridge id)kSecClass:(__bridge id)kSecClassGenericPassword,
             (__bridge id)kSecAttrService:@"app.sonexo.ludwiing.isonexo.web.v1",
             (__bridge id)kSecAttrAccount:slot};
}
static NSString *SXWLoad(NSString *slot) {
    if (!slot.length) return nil;
    NSMutableDictionary *q = [SXWQuery(slot) mutableCopy];
    q[(__bridge id)kSecReturnData] = @YES;
    CFTypeRef result = NULL;
    if (SecItemCopyMatching((__bridge CFDictionaryRef)q, &result) != errSecSuccess) return nil;
    NSString *s = [[NSString alloc] initWithData:CFBridgingRelease(result) encoding:NSUTF8StringEncoding];
    return SXWOpaque(s) ? s : nil;
}
static BOOL SXWSave(NSString *slot, NSString *refresh) {
    NSDictionary *q = SXWQuery(slot);
    NSDictionary *change = @{(__bridge id)kSecValueData:[refresh dataUsingEncoding:NSUTF8StringEncoding],
        (__bridge id)kSecAttrAccessible:(__bridge id)kSecAttrAccessibleWhenUnlockedThisDeviceOnly};
    OSStatus rc = SecItemUpdate((__bridge CFDictionaryRef)q, (__bridge CFDictionaryRef)change);
    if (rc != errSecItemNotFound) return rc == errSecSuccess;
    NSMutableDictionary *add = [q mutableCopy];
    [add addEntriesFromDictionary:change];
    return SecItemAdd((__bridge CFDictionaryRef)add, NULL) == errSecSuccess;
}
static BOOL SXWRemove(NSString *slot) {
    if (!slot.length) return YES;
    OSStatus rc = SecItemDelete((__bridge CFDictionaryRef)SXWQuery(slot));
    return rc == errSecSuccess || rc == errSecItemNotFound;
}

// Single-use, bounded, nonredirecting session. Never forward authorization headers.
typedef void (^SXWReply)(NSDictionary *json, NSInteger status);
@interface SXWRequest : NSObject <NSURLSessionDataDelegate>
@property(nonatomic) NSUInteger limit;
@property(nonatomic,strong) NSMutableData *bytes;
@property(nonatomic,copy) SXWReply reply;
@end
@implementation SXWRequest
- (void)URLSession:(NSURLSession *)s task:(NSURLSessionTask *)t willPerformHTTPRedirection:(NSHTTPURLResponse *)r newRequest:(NSURLRequest *)q completionHandler:(void (^)(NSURLRequest *))finish {
    finish(nil);
}
- (void)URLSession:(NSURLSession *)s dataTask:(NSURLSessionDataTask *)task didReceiveData:(NSData *)data {
    if (self.bytes.length + data.length > self.limit) { self.bytes = nil; [task cancel]; }
    else [self.bytes appendData:data];
}
- (void)URLSession:(NSURLSession *)s task:(NSURLSessionTask *)t didCompleteWithError:(NSError *)error {
    NSHTTPURLResponse *r = (NSHTTPURLResponse *)t.response;
    NSInteger status = error ? 0 : r.statusCode;
    id data = nil;
    if ([r.MIMEType.lowercaseString isEqual:@"application/json"] && self.bytes.length) {
        data = [NSJSONSerialization JSONObjectWithData:self.bytes options:0 error:NULL];
    }
    SXWReply reply = self.reply;
    self.reply = nil;
    [s finishTasksAndInvalidate];
    dispatch_async(dispatch_get_main_queue(), ^{reply([data isKindOfClass:NSDictionary.class] ? data : nil, status);});
}
@end
static NSString *SXWQueryString(NSDictionary *fields) {
    // All keys/values here are fixed ASCII, unreserved nonce data or the exact loopback URI.
    NSMutableArray *parts = [NSMutableArray array];
    NSCharacterSet *safe = [NSCharacterSet characterSetWithCharactersInString:@"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-._~"];
    for (NSString *k in fields) {
        [parts addObject:[NSString stringWithFormat:@"%@=%@", k, [fields[k] stringByAddingPercentEncodingWithAllowedCharacters:safe]]];
    }
    return [parts componentsJoinedByString:@"&"];
}
static void SXWSend(NSString *endpoint, NSString *bearer, NSDictionary *form, SXWReply reply) {
    NSURL *url = [NSURL URLWithString:[SXWRoot stringByAppendingString:endpoint]];
    NSMutableURLRequest *q = [NSMutableURLRequest requestWithURL:url];
    [q setValue:@"application/json" forHTTPHeaderField:@"Accept"];
    [q setValue:@"no-store" forHTTPHeaderField:@"Cache-Control"];
    if (bearer) [q setValue:[@"Bearer " stringByAppendingString:bearer] forHTTPHeaderField:@"Authorization"];
    if (form || [endpoint isEqual:@"revoke"]) q.HTTPMethod = @"POST";
    if (form) {
        [q setValue:@"application/x-www-form-urlencoded" forHTTPHeaderField:@"Content-Type"];
        q.HTTPBody = [SXWQueryString(form) dataUsingEncoding:NSUTF8StringEncoding];
    }
    SXWRequest *delegate = [SXWRequest new];
    delegate.limit = [endpoint isEqual:@"orbit"] ? 1048576 + 4096 : 16384;
    delegate.bytes = [NSMutableData data];
    delegate.reply = reply;
    NSURLSessionConfiguration *cfg = NSURLSessionConfiguration.ephemeralSessionConfiguration;
    cfg.URLCache = nil;
    cfg.URLCredentialStorage = nil;
    cfg.HTTPCookieStorage = nil;
    cfg.timeoutIntervalForResource = 20;
    cfg.timeoutIntervalForRequest = 15;
    NSURLSession *s = [NSURLSession sessionWithConfiguration:cfg delegate:delegate delegateQueue:nil];
    [[s dataTaskWithRequest:q] resume];
}
static BOOL SXWConfig(NSDictionary *json) {
    return SXWInteger(json[@"version"], 1, 1) && [json[@"client_id"] isEqual:@"sonexo-native"]
        && [json[@"scope"] isEqual:@"orbit.read"] && [json[@"pkce"] isEqual:@"S256"];
}
static BOOL SXWRotation(NSDictionary *json) {
    return SXWConfig(json) && json[@"refresh_token_rotation"] == (__bridge id)kCFBooleanTrue;
}
static NSString *SXWError(NSInteger status) {
    if (status == 429) return @"Límite temporal. Intenta de nuevo en un minuto.";
    if (status == 422) return @"La web no pudo exportar esta biblioteca.";
    if (status == 401) return @"El permiso venció. Vuelve a vincular tu cuenta.";
    if (!status || status >= 500) return @"No se pudo conectar con sonexo.app. Revisa tu conexión.";
    return @"El servidor no devolvió una respuesta compatible. Tu biblioteca local sigue intacta.";
}

static NSString *SXWParse(NSString *request, NSString *expectedHost, NSString *expectedState) {
    NSArray *lines = [request componentsSeparatedByString:@"\r\n"];
    NSArray *line = [lines.firstObject componentsSeparatedByString:@" "];
    if (line.count != 3 || ![line[0] isEqual:@"GET"] || ![line[2] isEqual:@"HTTP/1.1"] ||
        ![line[1] hasPrefix:@"/sonexo?"] || [line[1] containsString:@"#"]) return nil;
    BOOL found = NO;
    for (NSUInteger i=1; i<lines.count; i++) {
        NSString *header = lines[i];
        if (!header.length) break;
        NSRange sep = [header rangeOfString:@":"];
        if (sep.location == NSNotFound) return nil;
        if ([[header substringToIndex:sep.location].lowercaseString isEqual:@"host"]) {
            NSString *host = [[header substringFromIndex:sep.location + 1] stringByTrimmingCharactersInSet:NSCharacterSet.whitespaceCharacterSet];
            if (found || ![host isEqual:expectedHost]) return nil;
            found = YES;
        }
    }
    if (!found) return nil;
    NSArray *params = [NSURLComponents componentsWithString:line[1]].queryItems;
    if (params.count != 2) return nil;
    NSURLQueryItem *a = params[0], *b = params[1];
    if (![a.name isEqual:@"state"]) { b = params[0]; a = params[1]; }
    if (![a.name isEqual:@"state"] || ![a.value isEqual:expectedState]) return nil;
    if ([b.name isEqual:@"error"] && [b.value isEqual:@"access_denied"]) return @"";
    return [b.name isEqual:@"code"] && SXWOpaque(b.value) ? b.value : nil;
}

// SFSafariViewController keeps the process in the foreground. The broker only
// supports an HTTP loopback return. No app-wide scheme or LAN port is opened.
@interface SXWCallback : NSObject
@property(atomic) BOOL stopped;
@property(nonatomic,copy) NSString *state;
@property(nonatomic,copy) NSString *verifier;
@property(nonatomic,copy) NSString *host;
@property(nonatomic,copy) NSString *redirect;
@property(nonatomic) int listener;
@end
@implementation SXWCallback
- (instancetype)init {
    if (!(self = [super init])) return nil;
    _listener = -1;
    _state = SXWRandom();
    _verifier = SXWRandom();
    if (!_state || !_verifier) return nil;
    _listener = socket(AF_INET, SOCK_STREAM, 0);
    struct sockaddr_in addr = {0};
    addr.sin_len = sizeof addr;
    addr.sin_family = AF_INET;
    addr.sin_addr.s_addr = htonl(INADDR_LOOPBACK);
    socklen_t length = sizeof addr;
    if (_listener < 0 || bind(_listener, (struct sockaddr *)&addr, length) ||
        listen(_listener, 3) || getsockname(_listener, (struct sockaddr *)&addr, &length)
        || fcntl(_listener, F_SETFL, O_NONBLOCK) < 0 || ntohs(addr.sin_port) < 1024) return nil;
    _host = [NSString stringWithFormat:@"127.0.0.1:%u", (unsigned)ntohs(addr.sin_port)];
    _redirect = [NSString stringWithFormat:@"http://%@/sonexo", _host];
    return self;
}
- (void)dealloc { if (_listener >= 0) close(_listener); }
- (NSString *)readCode:(int)fd {
    struct pollfd p = {fd, POLLIN, 0};
    CFAbsoluteTime end = CFAbsoluteTimeGetCurrent() + 2.;
    char buf[16385] = {0};
    size_t used = 0;
    while (!self.stopped && used < sizeof(buf) - 1 && CFAbsoluteTimeGetCurrent() < end) {
        if (poll(&p, 1, 200) < 0) return nil;
        if (!(p.revents & POLLIN)) { if (p.revents) return nil; continue; }
        ssize_t n = recv(fd, buf+used, sizeof(buf)-1-used, MSG_DONTWAIT);
        if (n <= 0 || memchr(buf+used, 0, (size_t)n)) return nil;
        used += (size_t)n;
        if (strstr(buf, "\r\n\r\n")) return SXWParse([NSString stringWithUTF8String:buf],self.host,self.state);
    }
    return nil;
}
- (void)wait:(void (^)(NSString *code))done {
    dispatch_async(dispatch_get_global_queue(QOS_CLASS_USER_INITIATED, 0), ^{
        CFAbsoluteTime end = CFAbsoluteTimeGetCurrent() + 180.;
        struct pollfd p = {self.listener, POLLIN, 0};
        NSString *code = nil;
        while (!self.stopped && !code && CFAbsoluteTimeGetCurrent() < end) {
            if (poll(&p, 1, 200) <= 0) continue;
            struct sockaddr_in peer = {0};
            socklen_t size = sizeof peer;
            int fd = accept(p.fd, (struct sockaddr *)&peer, &size);
            if (fd < 0) continue;
            @autoreleasepool {
                if (peer.sin_addr.s_addr == htonl(INADDR_LOOPBACK)) code = [self readCode:fd];
                if (code) {
                    int on = 1;
                    if (!setsockopt(fd, SOL_SOCKET, SO_NOSIGPIPE, &on, sizeof on)) {
                        const char body[] = "HTTP/1.1 200 OK\r\nCache-Control: no-store\r\nContent-Type: text/plain; charset=utf-8\r\nReferrer-Policy: no-referrer\r\nConnection: close\r\n\r\nVuelve a iSonexo.";
                        send(fd,body,sizeof(body)-1,MSG_DONTWAIT);
                    }
                }
                close(fd);
            }
        }
        close(self.listener);
        self.listener = -1;
        dispatch_async(dispatch_get_main_queue(), ^{ if (!self.stopped) done(code); });
    });
}
@end

@interface SXWebPanel : UIViewController <SFSafariViewControllerDelegate>
@property(nonatomic,strong) UILabel *info;
@property(nonatomic,strong) UILabel *code;
@property(nonatomic,strong) UIButton *connectButton;
@property(nonatomic,strong) UIButton *importButton;
@property(nonatomic,strong) UIButton *autoButton;
@property(nonatomic,strong) UIButton *disconnectButton;
@property(nonatomic,strong) SXWCallback *pending;
@property(nonatomic,strong) SFSafariViewController *browser;

- (void)render;
@end

// Single active import. All state transitions and the Rust bridge are on main.
// Blocking keychain operations use a serial worker.
@interface SXWebSession : NSObject
@property(nonatomic,weak) SXWebPanel *panel;
@property(nonatomic,strong) dispatch_queue_t worker;
@property(nonatomic,copy) NSString *access;
@property(nonatomic,copy) NSString *refresh;
@property(nonatomic,copy) NSString *owner;
@property(nonatomic,copy) NSString *slot;
@property(nonatomic,copy) NSString *note;
@property(nonatomic,strong) NSDate *expiry;
@property(nonatomic,strong) NSDate *due;
@property(nonatomic,strong) NSTimer *timer;
@property(nonatomic) BOOL busy;
@property(nonatomic) BOOL automatic;
- (void)sync;
- (void)disconnect:(NSString *)message;
- (void)exchange:(NSDictionary *)fields remember:(BOOL)remember rotating:(BOOL)rotating;
- (void)read:(BOOL)allowRotation;
- (void)rotate;
@end

static SXWebSession *SXW;
static NSUserDefaults *SXWPrefs(void) { return NSUserDefaults.standardUserDefaults; }
@implementation SXWebSession
- (instancetype)init {
    if (!(self = [super init])) return nil;
    _worker = dispatch_queue_create("app.sonexo.web.secrets", DISPATCH_QUEUE_SERIAL);
    _slot = [SXWPrefs() stringForKey:SXWDevice];
    _owner = [SXWPrefs() stringForKey:SXWOwner];
    _automatic = [SXWPrefs() boolForKey:SXWAuto] && _slot.length > 0;
    _note = @"Vincula tu cuenta para importar tu música desde la web.";
    if (_slot.length && SXWOpaque(_owner)) {
        _busy = YES;
        _note = @"Abriendo la sesión guardada…";
        dispatch_async(_worker, ^{
            NSString *token = SXWLoad(self.slot);
            dispatch_async(dispatch_get_main_queue(), ^{
                self.refresh = token;
                if (!token) {
                    self.automatic = NO;
                    [SXWPrefs() removeObjectForKey:SXWAuto];
                }
                self.busy = NO;
                self.note = token ? @"Sesión guardada en el llavero." : @"No se pudo abrir el llavero. Vuelve a vincular tu cuenta.";
                [self.panel render];
                [self tick];
            });
        });
    }
    return self;
}
- (void)begin:(NSString *)message {
    self.busy = YES; self.note = message; [self.panel render];
}
- (void)finish:(NSString *)message {
    self.busy = NO;
    self.note = message;
    self.due = [NSDate dateWithTimeIntervalSinceNow:60];
    [self.panel render];
}
- (BOOL)linked {
    return self.refresh.length || (self.access.length && self.expiry.timeIntervalSinceNow > 0);
}
- (void)tick {
    if (self.busy || UIApplication.sharedApplication.applicationState != UIApplicationStateActive) return;
    if (self.access && self.expiry.timeIntervalSinceNow <= 0 && !self.refresh) {
        self.access = nil;
        self.automatic = NO;
        [self finish:@"El permiso temporal venció. Tus importaciones siguen aquí."];
    }
    if (self.automatic && self.linked && self.due.timeIntervalSinceNow <= 0) [self sync];
}
- (void)sync {
    if (self.busy || !self.linked) return;
    if ([SXCall(@"options",nil)[@"offline"] boolValue]) {
        [self finish:@"Lectura en pausa por el modo sin conexión."]; return;
    }
    [self begin:@"Consultando tu órbita…"];
    if (self.refresh && (!self.access || self.expiry.timeIntervalSinceNow <= 60)) [self rotate];
    else [self read:YES];
}
- (void)rotate {
    SXWSend(@"config", nil, nil, ^(NSDictionary *cfg, NSInteger status) {
        if (!SXWRotation(cfg)) {
            [self finish:status == 200 ? @"El servidor no admite la renovación en este momento." : SXWError(status)];
            return;
        }
        [self exchange:@{@"client_id":@"sonexo-native", @"grant_type":@"refresh_token", @"refresh_token":self.refresh}
            remember:YES rotating:YES];
    });
}
- (void)disconnect:(NSString *)message {
    [self begin:@"Desconectando…"];
    NSString *token = self.refresh ?: self.access;
    NSString *slot = self.slot;
    self.access = nil; self.refresh = nil; self.slot = nil; self.owner = nil; self.automatic = NO;
    for (NSString *key in @[SXWDevice,SXWOwner,SXWTime,SXWAuto]) [SXWPrefs() removeObjectForKey:key];
    dispatch_async(self.worker, ^{
        BOOL removed = SXWRemove(slot);
        dispatch_async(dispatch_get_main_queue(), ^{
            if (!token) { [self finish:removed ? message : @"El llavero no confirmó la eliminación."]; return; }
            SXWSend(@"revoke",token,nil,^(NSDictionary *json, NSInteger status){
                NSString *detail = status == 204 ? @"" : @" La web no confirmó la revocación.";
                if (!removed) detail = [detail stringByAppendingString:@" El llavero no confirmó la eliminación."];
                [self finish:[message stringByAppendingString:detail]];
            });
        });
    });
}
- (void)storeThen:(void (^)(void))action {
    if (!self.refresh) { action(); return; }
    NSString *slot = self.slot ?: NSUUID.UUID.UUIDString;
    NSString *refresh = self.refresh;
    dispatch_async(self.worker, ^{
        BOOL ok = SXWSave(slot,refresh);
        dispatch_async(dispatch_get_main_queue(), ^{
            if (!ok) { [self disconnect:@"No se pudo guardar la sesión de forma segura."]; return; }
            self.slot = slot;
            [SXWPrefs() setObject:slot forKey:SXWDevice];
            action();
        });
    });
}
- (void)exchange:(NSDictionary *)fields remember:(BOOL)remember rotating:(BOOL)rotating {
    [self begin:@"Verificando el permiso…"];
    NSDate *start = NSDate.date;
    SXWSend(@"token",nil,fields,^(NSDictionary *json, NSInteger status) {
        if (status != 200) {
            if (rotating && (status == 401 || ((status == 400 || status == 403) && json))) {
                [self disconnect:@"El permiso ya no es válido. Vuelve a vincular tu cuenta."];
            } else [self finish:SXWError(status)];
            return;
        }
        NSString *access = json[@"access_token"], *refresh = json[@"refresh_token"];
        NSNumber *ttl = json[@"expires_in"];
        if (![json[@"scope"] isEqual:@"orbit.read"] || ![json[@"token_type"] isEqual:@"Bearer"]
            || !SXWInteger(ttl, refresh ? 120 : 1, 900) || !SXWOpaque(access)
            || (refresh && (!remember || !SXWOpaque(refresh) || [access isEqual:refresh]))
            || (rotating && (!refresh || [self.refresh isEqual:refresh] || [self.refresh isEqual:access]))
            || json.count != (refresh ? 5 : 4)) {
            [self finish:@"La respuesta de autorización no es válida."];
            return;
        }
        self.access = access; self.refresh = refresh;
        self.expiry = [start dateByAddingTimeInterval:ttl.integerValue];
        if (rotating) [self storeThen:^{ [self read:NO]; }];
        else [self read:NO];
    });
}
- (void)read:(BOOL)allowRotation {
    if (self.expiry.timeIntervalSinceNow <= 0) { [self disconnect:SXWError(401)]; return; }
    SXWSend(@"orbit",self.access,nil,^(NSDictionary *json, NSInteger status) {
        if (status == 401 && allowRotation && self.refresh) { [self rotate]; return; }
        if (status != 200) {
            if (status == 401 && !self.refresh) { [self disconnect:SXWError(status)]; return; }
            if (!self.owner || (self.refresh && !self.slot)) [self disconnect:SXWError(status)];
            else [self finish:SXWError(status)];
            return;
        }
        NSDictionary *m = json[@"music"];
        if (json.count != 2 || !SXWOpaque(json[@"account"]) || ![m isKindOfClass:NSDictionary.class]
            || !SXWInteger(m[@"version"],1,1) || ![m[@"saved"] isKindOfClass:NSArray.class]
            || ![m[@"orbit"] isKindOfClass:NSArray.class] || ![m[@"albums"] isKindOfClass:NSArray.class]
            || ![m[@"playlists"] isKindOfClass:NSArray.class] || [m[@"playlists"] count] > 256) {
            [self disconnect:@"El formato de esta biblioteca no es compatible."]; return;
        }
        NSString *owner = SXWHash(json[@"account"]);
        if (self.owner && ![self.owner isEqual:owner]) {
            [self disconnect:@"La cuenta cambió. Se detuvo la importación para proteger tu biblioteca."];
            return;
        }
        self.owner = owner;
        [SXWPrefs() setObject:owner forKey:SXWOwner];
        void (^apply)(void) = ^{
            NSInteger count = SXImportWebMusic(m);
            if (count < 0) { [self finish:@"No se pudo importar esta biblioteca."]; return; }
            [SXWPrefs() setObject:NSDate.date forKey:SXWTime];
            [self finish:[NSString stringWithFormat:@"Importación completada · %ld pistas. La web no cambió.", (long)count]];
        };
        if (!self.slot && self.refresh) [self storeThen:apply];
        else apply();
    });
}
@end

@implementation SXWebPanel
- (UILabel *)label:(NSString *)text style:(UIFontTextStyle)style color:(UIColor *)color {
    UILabel *l = [UILabel new];
    l.numberOfLines = 0;
    l.font = [UIFont preferredFontForTextStyle:style];
    l.adjustsFontForContentSizeCategory = YES;
    l.text = text; l.textColor = color;
    return l;
}
- (UIButton *)button:(NSString *)title action:(SEL)action {
    UIButton *b = [UIButton buttonWithType:UIButtonTypeSystem];
    [b setTitle:title forState:UIControlStateNormal];
    b.titleLabel.font = [UIFont preferredFontForTextStyle:UIFontTextStyleHeadline];
    b.titleLabel.adjustsFontForContentSizeCategory = YES;
    b.titleLabel.numberOfLines = 0;
    b.backgroundColor = UIColor.secondarySystemGroupedBackgroundColor;
    b.layer.cornerRadius = 14;
    [b.heightAnchor constraintGreaterThanOrEqualToConstant:50].active = YES;
    [b addTarget:self action:action forControlEvents:UIControlEventTouchUpInside];
    return b;
}
- (void)viewDidLoad {
    [super viewDidLoad];
    self.title = @"Sonexo Web";
    self.view.backgroundColor = UIColor.systemGroupedBackgroundColor;
    self.navigationItem.rightBarButtonItem = [[UIBarButtonItem alloc] initWithBarButtonSystemItem:UIBarButtonSystemItemDone target:self action:@selector(close)];
    UIScrollView *scroll = [UIScrollView new];
    scroll.translatesAutoresizingMaskIntoConstraints = NO;
    [self.view addSubview:scroll];
    UILabel *heading = [self label:@"Tu órbita en este equipo" style:UIFontTextStyleTitle2 color:UIColor.labelColor];
    UILabel *detail = [self label:@"Inicia sesión con Google en sonexo.app desde Safari y permite la lectura. La importación combina música con tu biblioteca local. Tus archivos se quedan aquí." style:UIFontTextStyleBody color:UIColor.secondaryLabelColor];
    self.info = [self label:nil style:UIFontTextStyleCallout color:UIColor.systemTealColor];
    self.code = [self label:nil style:UIFontTextStyleTitle1 color:UIColor.labelColor];
    self.code.font = [UIFont monospacedSystemFontOfSize:28 weight:UIFontWeightSemibold];
    self.code.textAlignment = NSTextAlignmentCenter;
    self.connectButton = [self button:@"Vincular con sonexo.app" action:@selector(connectWeb)];
    self.importButton = [self button:@"Importar ahora" action:@selector(syncNow)];
    self.autoButton = [self button:@"Activar lectura automática" action:@selector(toggle)];
    self.disconnectButton = [self button:@"Desconectar" action:@selector(disconnect)];
    self.disconnectButton.tintColor = UIColor.systemRedColor;
    UILabel *footnote = [self label:@"La lectura automática consulta la web cada minuto mientras iSonexo está en primer plano. El acceso temporal dura hasta 15 minutos. Si el servidor lo permite, podrás recordar esta sesión en el llavero del dispositivo." style:UIFontTextStyleFootnote color:UIColor.secondaryLabelColor];
    UIStackView *stack = [[UIStackView alloc] initWithArrangedSubviews:@[heading,detail,self.info,self.code,self.connectButton,self.importButton,self.autoButton,self.disconnectButton,footnote]];
    stack.translatesAutoresizingMaskIntoConstraints = NO;
    stack.axis = UILayoutConstraintAxisVertical; stack.spacing = 16;
    [scroll addSubview:stack];
    UILayoutGuide *safe = self.view.safeAreaLayoutGuide, *g = scroll.contentLayoutGuide;
    [NSLayoutConstraint activateConstraints:@[
        [scroll.leadingAnchor constraintEqualToAnchor:safe.leadingAnchor],
        [scroll.trailingAnchor constraintEqualToAnchor:safe.trailingAnchor],
        [scroll.topAnchor constraintEqualToAnchor:safe.topAnchor],
        [scroll.bottomAnchor constraintEqualToAnchor:safe.bottomAnchor],
        [stack.topAnchor constraintEqualToAnchor:g.topAnchor constant:20],
        [stack.leadingAnchor constraintEqualToAnchor:g.leadingAnchor constant:20],
        [stack.trailingAnchor constraintEqualToAnchor:g.trailingAnchor constant:-20],
        [stack.widthAnchor constraintEqualToAnchor:scroll.frameLayoutGuide.widthAnchor constant:-40],
        [stack.bottomAnchor constraintEqualToAnchor:g.bottomAnchor constant:-24]
    ]];
    SXW.panel = self;
    [self render];
}
- (void)render {
    BOOL linked = SXW.linked;
    NSString *text = SXW.note;
    NSDate *last = [SXWPrefs() objectForKey:SXWTime];
    if ([last isKindOfClass:NSDate.class]) {
        NSString *date = [NSDateFormatter localizedStringFromDate:last dateStyle:NSDateFormatterShortStyle timeStyle:NSDateFormatterShortStyle];
        text = [text stringByAppendingFormat:@"\nÚltima lectura · %@", date];
    }
    if (linked) text = [text stringByAppendingFormat:@"\n%@", SXW.refresh ? @"Sesión en el llavero" : @"Acceso temporal"];
    self.info.text = text;
    self.code.hidden = self.pending == nil;
    self.connectButton.hidden = linked;
    self.importButton.hidden = !linked;
    self.autoButton.hidden = !linked;
    self.disconnectButton.hidden = !linked && !SXW.owner && !SXW.slot;
    [self.autoButton setTitle:SXW.automatic ? @"Pausar lectura automática" : @"Activar lectura automática" forState:UIControlStateNormal];
    self.connectButton.enabled = self.importButton.enabled = self.disconnectButton.enabled = self.autoButton.enabled = !SXW.busy;
    self.navigationItem.rightBarButtonItem.enabled = !self.pending;
    self.navigationController.modalInPresentation = SXW.busy;
}
- (void)close {
    [self dismissViewControllerAnimated:YES completion:nil];
}
- (void)syncNow { [SXW sync]; }
- (void)toggle {
    SXW.automatic = !SXW.automatic;
    [SXWPrefs() setBool:SXW.automatic && SXW.refresh != nil forKey:SXWAuto];
    [self render];
    [SXW tick];
}
- (void)disconnect {
    [SXW disconnect:@"Se desconectó la cuenta. Se conservaron las canciones importadas."];
}
- (void)connectWeb {
    if (SXW.busy) return;
    if ([SXCall(@"options",nil)[@"offline"] boolValue]) {
        [SXW finish:@"Desactiva el modo sin conexión para vincular tu cuenta."]; return;
    }
    if (SXW.slot && !SXW.refresh) {
        [SXW finish:@"Desconecta la sesión anterior antes de vincularte de nuevo."];
        return;
    }
    [SXW begin:@"Comprobando el servicio de vinculación…"];
    SXWSend(@"config",nil,nil,^(NSDictionary *config, NSInteger status) {
        if (!self.view.window) { [SXW finish:@"Se canceló la vinculación."]; return; }
        if (!SXWConfig(config)) {
            [SXW finish:(status == 200 || status == 404 || status == 405 || status == 501)
                ? @"sonexo.app aún no ofrece una vinculación compatible con esta versión."
                : SXWError(status)];
            return;
        }
        self.pending = [SXWCallback new];
        if (!self.pending) { [SXW finish:@"No se pudo preparar el retorno local. Intenta de nuevo."]; return; }
        NSString *code = [SXWHash(self.pending.verifier) substringToIndex:10];
        self.code.text = code;
        [SXW begin:@"Compara este código con el de la página de autorización."];
        NSString *prompt = [NSString stringWithFormat:@"Código de sonexo.app\n%@\n\nSolo pulsa Permitir lectura si los códigos coinciden. Se combinarán las canciones con las de este dispositivo.",code];
        UIAlertController *a = [UIAlertController alertControllerWithTitle:@"Autorizar lectura" message:prompt preferredStyle:UIAlertControllerStyleAlert];
        [a addAction:[UIAlertAction actionWithTitle:@"Continuar una vez" style:UIAlertActionStyleDefault handler:^(UIAlertAction *action){[self openBrowser:NO];}]];
        if (SXWRotation(config)) {
            [a addAction:[UIAlertAction actionWithTitle:@"Recordar este equipo" style:UIAlertActionStyleDefault handler:^(UIAlertAction *action){[self openBrowser:YES];}]];
        }
        [a addAction:[UIAlertAction actionWithTitle:@"Cancelar" style:UIAlertActionStyleCancel handler:^(UIAlertAction *action){
            self.pending = nil;
            [SXW finish:@"Se canceló la vinculación."];
        }]];
        [self presentViewController:a animated:YES completion:nil];
    });
}
- (void)openBrowser:(BOOL)remember {
    SXWCallback *cb = self.pending;
    NSMutableDictionary *args = [@{@"response_type":@"code", @"client_id":@"sonexo-native", @"scope":@"orbit.read",
        @"redirect_uri":cb.redirect, @"state":cb.state, @"code_challenge":SXWHash(cb.verifier), @"code_challenge_method":@"S256"} mutableCopy];
    if (remember) args[@"access_type"] = @"offline";
    NSURL *url = [NSURL URLWithString:[NSString stringWithFormat:@"%@authorize?%@",SXWRoot,SXWQueryString(args)]];
    self.browser = [[SFSafariViewController alloc] initWithURL:url];
    self.browser.delegate = self;
    self.browser.modalInPresentation = YES;
    self.browser.modalPresentationStyle = UIModalPresentationFullScreen;
    [self presentViewController:self.browser animated:YES completion:^{
        [cb wait:^(NSString *code){
            if (self.pending != cb) return;
            self.pending = nil;
            self.browser.delegate = nil;
            [self.browser dismissViewControllerAnimated:YES completion:nil];
            self.browser = nil;
            if (!code.length) { [SXW finish:code ? @"Permiso denegado." : @"Se agotó el tiempo para autorizar."]; return; }
            [SXW exchange:@{@"grant_type":@"authorization_code", @"client_id":@"sonexo-native", @"redirect_uri":cb.redirect,
                @"code":code, @"code_verifier":cb.verifier} remember:remember rotating:NO];
        }];
    }];
}
- (void)safariViewControllerDidFinish:(SFSafariViewController *)controller {
    if (controller != self.browser) return;
    self.pending.stopped = YES;
    self.pending = nil; self.browser = nil;
    [SXW finish:@"Se canceló la vinculación."];
}
@end

void SXResumeWebLink(void) {
    if (!SXW) {
        SXW = [SXWebSession new];
        SXW.timer = [NSTimer scheduledTimerWithTimeInterval:5 repeats:YES block:^(NSTimer *timer){ [SXW tick]; }];
    }
    [SXW tick];
}
void SXShowWebLink(UIViewController *host) {
    SXResumeWebLink();
    UINavigationController *nav = [[UINavigationController alloc] initWithRootViewController:[SXWebPanel new]];
    nav.overrideUserInterfaceStyle = UIUserInterfaceStyleDark;
    nav.view.tintColor = UIColor.systemTealColor;
    nav.modalPresentationStyle = UIModalPresentationFormSheet;
    [host presentViewController:nav animated:YES completion:nil];
}

// Offline regression checks. No network connection, cache or keychain mutation.
BOOL SXWebLinkSelfTest(void) {
    NSString *verifier = @"dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk";
    NSString *challenge = SXWHash(verifier);
    if (![challenge isEqual:@"E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM"]) return NO;
    NSString *host = @"127.0.0.1:48123";
    NSString *line = [NSString stringWithFormat:@"GET /sonexo?state=%@&code=%@ HTTP/1.1\r\nHost: %@\r\n\r\n", verifier, challenge, host];
    if (![SXWParse(line,host,verifier) isEqual:challenge] || SXWParse(line,host,challenge) ||
        SXWParse(line,@"localhost:48123",verifier) ||
        SXWParse([line stringByReplacingOccurrencesOfString:@"&code" withString:@"&state=a&code"],host,verifier) ||
        SXWParse([line stringByReplacingOccurrencesOfString:@"Host:" withString:@"Host: 127.0.0.1:48123\r\nHost:"],host,verifier)) return NO;
    NSMutableDictionary *cfg = [@{@"version":@1, @"client_id":@"sonexo-native", @"scope":@"orbit.read", @"pkce":@"S256"} mutableCopy];
    if (!SXWConfig(cfg) || SXWRotation(cfg)) return NO;
    cfg[@"refresh_token_rotation"] = @YES;
    if (!SXWRotation(cfg)) return NO;
    cfg[@"scope"] = @"orbit.write";
    return !SXWConfig(cfg) && !SXWRotation(cfg) && !SXWOpaque(@"malformed");
}
