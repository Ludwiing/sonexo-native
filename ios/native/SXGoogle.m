// Google identifies a local profile only. UserInfo is fetched directly via TLS.
// Neither desktop secrets, browser storage nor durable Google tokens are used.
#import "SXBridge.h"
#import <AuthenticationServices/AuthenticationServices.h>
#import <CommonCrypto/CommonDigest.h>
#import <Security/Security.h>

static NSString *const GoogleHelp = @"Esta compilación no está configurada para Google con el identificador instalado. Puedes vincular sonexo.app para importar tu música desde el navegador.";
static NSString *GText(id text) { return [text isKindOfClass:NSString.class] ? text : @""; }
static BOOL GLocal(void) { return [SXCall(@"options",nil)[@"offline"] boolValue]; }
static NSString *GScheme(NSString *client) {
    if (!client.length || client.length > 250 ||
        [client rangeOfString:@"\\A[0-9]+[-a-zA-Z0-9]*\\.apps\\.googleusercontent\\.com\\z"
            options:NSRegularExpressionSearch].location != 0) return nil;
    return [[[client componentsSeparatedByString:@"."] reverseObjectEnumerator].allObjects componentsJoinedByString:@"."];
}
static NSString *GConfig(void) {
    NSDictionary *p = NSBundle.mainBundle.infoDictionary;
    NSString *client = GText(p[@"GIDClientID"]), *scheme = GScheme(client);
    if (!scheme || ![NSBundle.mainBundle.bundleIdentifier isEqual:GText(p[@"SXGoogleBundleID"])]) return nil;
    if (![p[@"CFBundleURLTypes"] isKindOfClass:NSArray.class]) return nil;
    for (NSDictionary *d in p[@"CFBundleURLTypes"]) {
        if ([d isKindOfClass:NSDictionary.class] && [d[@"CFBundleURLSchemes"] isKindOfClass:NSArray.class]
            && [d[@"CFBundleURLSchemes"] containsObject:scheme]) return client;
    }
    return nil;
}
static NSString *GBase64(const void *p, NSUInteger n) {
    NSString *s = [[NSData dataWithBytes:p length:n] base64EncodedStringWithOptions:0];
    return [[[s stringByReplacingOccurrencesOfString:@"+" withString:@"-"]
        stringByReplacingOccurrencesOfString:@"/" withString:@"_"] stringByReplacingOccurrencesOfString:@"=" withString:@""];
}
static NSString *GRandom(void) {
    uint8_t b[32];
    return SecRandomCopyBytes(kSecRandomDefault, sizeof b, b)==errSecSuccess ? GBase64(b,sizeof b) : nil;
}
static NSString *GChallenge(NSString *verifier) {
    NSData *data = [verifier dataUsingEncoding:NSUTF8StringEncoding];
    unsigned char b[CC_SHA256_DIGEST_LENGTH];
    CC_SHA256(data.bytes, (CC_LONG)data.length, b);
    return GBase64(b,sizeof b);
}
static NSString *GForm(NSDictionary *fields) {
    NSCharacterSet *allowed = [NSCharacterSet characterSetWithCharactersInString:@"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-._~"];
    NSMutableArray *a = [NSMutableArray array];
    for (NSString *k in fields) {
        NSString *encoded = [fields[k] stringByAddingPercentEncodingWithAllowedCharacters:allowed];
        [a addObject:[NSString stringWithFormat:@"%@=%@", k, encoded]];
    }
    return [a componentsJoinedByString:@"&"];
}
static BOOL GTicket(NSString *s) {
    return s.length && s.length <= 8192 &&
        [s rangeOfCharacterFromSet:[NSCharacterSet controlCharacterSet]].location==NSNotFound &&
        [s rangeOfCharacterFromSet:[NSCharacterSet whitespaceAndNewlineCharacterSet]].location==NSNotFound;
}
static NSString *GCode(NSURL *url, NSString *redirect, NSString *state) {
    if (!state.length || !url || ![url.absoluteString hasPrefix:[redirect stringByAppendingString:@"?"]]) return nil;
    NSURLComponents *u = [NSURLComponents componentsWithURL:url resolvingAgainstBaseURL:NO];
    if (!u || u.fragment) return nil;
    NSMutableDictionary *items = [NSMutableDictionary dictionary];
    for (NSURLQueryItem *part in u.queryItems) {
        if (items[part.name]) return nil;
        items[part.name] = part.value ?: @"";
    }
    if (![state isEqual:items[@"state"]] || items[@"error"] ||
        (items[@"iss"] && ![items[@"iss"] isEqual:@"https://accounts.google.com"])) return nil;
    return GTicket(items[@"code"]) ? items[@"code"] : nil;
}
static NSDictionary *GProfile(NSDictionary *d) {
    if (![d isKindOfClass:NSDictionary.class]) return nil;
    NSString *email=GText(d[@"email"]), *name=GText(d[@"name"]);
    NSNumber *verified=d[@"email_verified"];
    if (![verified isKindOfClass:NSNumber.class] || CFGetTypeID((__bridge CFTypeRef)verified)!=CFBooleanGetTypeID() ||
        !verified.boolValue || !GTicket(GText(d[@"sub"])) || !GTicket(email) || email.length>320 ||
        ![email containsString:@"@"] || !name.length || name.length>256 ||
        [name rangeOfCharacterFromSet:NSCharacterSet.controlCharacterSet].location!=NSNotFound) return nil;
    return @{@"name":name, @"email":email};
}
static NSMutableDictionary *GQuery(void) {
    return [@{(__bridge id)kSecClass:(__bridge id)kSecClassGenericPassword,
        (__bridge id)kSecAttrService:@"app.sonexo.ludwiing.isonexo.google.profile",
        (__bridge id)kSecAttrAccount:@"local-google-profile"} mutableCopy];
}
static NSDictionary *GRead(void) {
    NSMutableDictionary *query=GQuery();
    query[(__bridge id)kSecReturnData]=@YES;
    CFTypeRef value=NULL;
    if (SecItemCopyMatching((__bridge CFDictionaryRef)query,&value)!=errSecSuccess) return nil;
    NSData *data=CFBridgingRelease(value);
    NSDictionary *d=[NSJSONSerialization JSONObjectWithData:data options:0 error:NULL];
    return [d isKindOfClass:NSDictionary.class] && GText(d[@"name"]).length && GText(d[@"email"]).length ? d : nil;
}
static BOOL GWrite(NSDictionary *profile) {
    NSMutableDictionary *query=GQuery();
    if (!profile) {
        OSStatus rc=SecItemDelete((__bridge CFDictionaryRef)query);
        return rc==errSecSuccess || rc==errSecItemNotFound;
    }
    NSData *data=[NSJSONSerialization dataWithJSONObject:profile options:0 error:NULL];
    if (!data) return NO;
    NSDictionary *change=@{(__bridge id)kSecValueData:data,
                          (__bridge id)kSecAttrAccessible:(__bridge id)kSecAttrAccessibleWhenUnlockedThisDeviceOnly};
    OSStatus rc=SecItemUpdate((__bridge CFDictionaryRef)query,(__bridge CFDictionaryRef)change);
    if (rc!=errSecItemNotFound) return rc==errSecSuccess;
    [query addEntriesFromDictionary:change];
    return SecItemAdd((__bridge CFDictionaryRef)query,NULL)==errSecSuccess;
}
static void GAlert(UIViewController *host,NSString *message) {
    if (!host.viewIfLoaded.window || host.presentedViewController) return;
    UIAlertController *a=[UIAlertController alertControllerWithTitle:@"Perfil de Google" message:message preferredStyle:UIAlertControllerStyleAlert];
    [a addAction:[UIAlertAction actionWithTitle:@"Aceptar" style:UIAlertActionStyleCancel handler:nil]];
    [host presentViewController:a animated:YES completion:nil];
}
static void GLater(dispatch_block_t action) {
    dispatch_after(dispatch_time(DISPATCH_TIME_NOW, 400*NSEC_PER_MSEC),dispatch_get_main_queue(),action);
}

@interface SXGoogleSession : NSObject <ASWebAuthenticationPresentationContextProviding, NSURLSessionTaskDelegate>
@property(nonatomic,weak) UIViewController *host;
@property(nonatomic,strong) ASWebAuthenticationSession *auth;
@property(nonatomic,strong) NSURLSession *network;
@end

static SXGoogleSession *googleLogin;
@implementation SXGoogleSession
- (ASPresentationAnchor)presentationAnchorForWebAuthenticationSession:(ASWebAuthenticationSession *)session {
    return self.host.view.window;
}
- (void)URLSession:(NSURLSession *)session task:(NSURLSessionTask *)task willPerformHTTPRedirection:(NSHTTPURLResponse *)response newRequest:(NSURLRequest *)request completionHandler:(void (^)(NSURLRequest *))completion {
    completion(nil);
}
- (void)finish:(NSString *)error profile:(NSDictionary *)profile {
    UIViewController *host=self.host;
    self.auth=nil;
    [self.network finishTasksAndInvalidate];
    self.network=nil;
    googleLogin=nil;
    if (error) { GLater(^{ GAlert(host,error); }); return; }
    if (!profile || !host.viewIfLoaded.window || host.presentedViewController) return;
    NSString *message=[NSString stringWithFormat:@"%@\n%@\n\nCorreo verificado por Google. Puedes guardar el nombre y el correo en el llavero de este dispositivo. La música se conserva en tu biblioteca actual.",profile[@"name"],profile[@"email"]];
    UIAlertController *a=[UIAlertController alertControllerWithTitle:@"Guardar perfil local" message:message preferredStyle:UIAlertControllerStyleAlert];
    [a addAction:[UIAlertAction actionWithTitle:@"Guardar en este dispositivo" style:UIAlertActionStyleDefault handler:^(UIAlertAction *action) {
        BOOL saved=GWrite(profile);
        GLater(^{ GAlert(host,saved ? @"Perfil guardado." : @"No se pudo guardar el perfil en el llavero."); });
    }]];
    [a addAction:[UIAlertAction actionWithTitle:@"Cancelar" style:UIAlertActionStyleCancel handler:nil]];
    [host presentViewController:a animated:YES completion:nil];
}
- (void)fetch:(NSURLRequest *)request result:(void (^)(NSDictionary *))result {
    if (GLocal()) { [self finish:@"Las consultas en línea están desactivadas." profile:nil]; return; }
    [[self.network dataTaskWithRequest:request completionHandler:^(NSData *data,NSURLResponse *response,NSError *error) {
        NSDictionary *reply=nil;
        if (!error && [response isKindOfClass:NSHTTPURLResponse.class] &&
            [(NSHTTPURLResponse *)response statusCode]==200 && [response.URL isEqual:request.URL] &&
            data.length && data.length<=65536) reply=[NSJSONSerialization JSONObjectWithData:data options:0 error:NULL];
        dispatch_async(dispatch_get_main_queue(), ^{
            if ([reply isKindOfClass:NSDictionary.class]) result(reply);
            else [self finish:@"Google no pudo confirmar la cuenta. Comprueba la conexión y el cliente OAuth para iOS, o vincula sonexo.app." profile:nil];
        });
    }] resume];
}
- (void)exchange:(NSString *)code client:(NSString *)client redirect:(NSString *)redirect verifier:(NSString *)verifier {
    NSURLSessionConfiguration *config=NSURLSessionConfiguration.ephemeralSessionConfiguration;
    config.HTTPShouldSetCookies=NO; config.URLCache=nil; config.URLCredentialStorage=nil;
    config.timeoutIntervalForRequest=18; config.timeoutIntervalForResource=30;
    self.network=[NSURLSession sessionWithConfiguration:config delegate:self delegateQueue:nil];
    NSMutableURLRequest *token=[NSMutableURLRequest requestWithURL:[NSURL URLWithString:@"https://oauth2.googleapis.com/token"]];
    token.HTTPMethod=@"POST";
    [token setValue:@"application/x-www-form-urlencoded" forHTTPHeaderField:@"Content-Type"];
    token.HTTPBody=[GForm(@{@"grant_type":@"authorization_code",@"client_id":client,@"code":code,
                             @"code_verifier":verifier,@"redirect_uri":redirect}) dataUsingEncoding:NSUTF8StringEncoding];
    [self fetch:token result:^(NSDictionary *d) {
        NSString *bearer=GText(d[@"access_token"]);
        if (!GTicket(bearer) || ![GText(d[@"token_type"]).lowercaseString isEqual:@"bearer"]) {
            [self finish:@"Google no devolvió una autorización válida." profile:nil]; return;
        }
        NSMutableURLRequest *user=[NSMutableURLRequest requestWithURL:[NSURL URLWithString:@"https://openidconnect.googleapis.com/v1/userinfo"]];
        [user setValue:[@"Bearer " stringByAppendingString:bearer] forHTTPHeaderField:@"Authorization"];
        [self fetch:user result:^(NSDictionary *info) {
            NSDictionary *profile=GProfile(info);
            [self finish:profile ? nil : @"Google no proporcionó un nombre y un correo verificado." profile:profile];
        }];
    }];
}
- (void)start:(NSString *)client {
    NSString *scheme=GScheme(client), *state=GRandom(), *verifier=GRandom();
    if (!scheme || !state || !verifier || !self.host.view.window || GLocal()) {
        [self finish:@"No se pudo iniciar la autorización en este momento." profile:nil]; return;
    }
    NSString *redirect=[scheme stringByAppendingString:@":/oauth2redirect"];
    NSString *query=GForm(@{@"client_id":client,@"response_type":@"code",@"scope":@"openid email profile",
                             @"state":state,@"redirect_uri":redirect,@"prompt":@"select_account",
                             @"code_challenge":GChallenge(verifier),@"code_challenge_method":@"S256"});
    NSURL *url=[NSURL URLWithString:[@"https://accounts.google.com/o/oauth2/v2/auth?" stringByAppendingString:query]];
    __weak SXGoogleSession *weakSelf=self;
    self.auth=[[ASWebAuthenticationSession alloc] initWithURL:url callbackURLScheme:scheme completionHandler:^(NSURL *callback,NSError *error) {
        dispatch_async(dispatch_get_main_queue(), ^{
            SXGoogleSession *strong=weakSelf;
            if (!strong || googleLogin!=strong) return;
            strong.auth=nil;
            NSString *code=GCode(callback,redirect,state);
            if (error.code==ASWebAuthenticationSessionErrorCodeCanceledLogin) { [strong finish:nil profile:nil]; return; }
            if (error || !code) { [strong finish:@"Google no confirmó la autorización. Puedes vincular sonexo.app desde Mi perfil." profile:nil]; return; }
            [strong exchange:code client:client redirect:redirect verifier:verifier];
        });
    }];
    self.auth.presentationContextProvider=self;
    self.auth.prefersEphemeralWebBrowserSession=YES;
    if (![self.auth start]) [self finish:@"No se pudo abrir la ventana segura de Google." profile:nil];
}
@end

void SXShowGoogle(UIViewController *host) {
    if (!host || host.presentedViewController) return;
    if (googleLogin) { GAlert(host,@"Ya se está verificando una cuenta."); return; }
    NSDictionary *stored=GRead();
    NSString *client=GConfig();
    BOOL offline=GLocal();
    NSString *prompt=offline ? @"Activa las consultas en línea para identificarte." :
        (client ? @"Verifica tu correo y nombre con Google. Este perfil es local. Para importar música, vincula sonexo.app." : GoogleHelp);
    if (stored) prompt=[NSString stringWithFormat:@"%@\n%@\n\n%@",stored[@"name"],stored[@"email"],prompt];
    UIAlertController *a=[UIAlertController alertControllerWithTitle:@"Perfil de Google" message:prompt preferredStyle:UIAlertControllerStyleAlert];
    if (client && !offline) [a addAction:[UIAlertAction actionWithTitle:stored ? @"Cambiar cuenta" : @"Continuar con Google" style:UIAlertActionStyleDefault handler:^(UIAlertAction *action) {
        GLater(^{
            if (googleLogin || host.presentedViewController) return;
            googleLogin=[SXGoogleSession new]; googleLogin.host=host; [googleLogin start:client];
        });
    }]];
    if (!offline) [a addAction:[UIAlertAction actionWithTitle:@"Vincular sonexo.app" style:UIAlertActionStyleDefault handler:^(UIAlertAction *action) {
        GLater(^{ if (!host.presentedViewController && !GLocal()) SXShowWebLink(host); });
    }]];
    if (stored) [a addAction:[UIAlertAction actionWithTitle:@"Quitar perfil de este dispositivo" style:UIAlertActionStyleDestructive handler:^(UIAlertAction *action) {
        BOOL done=GWrite(nil);
        GLater(^{ GAlert(host,done ? @"Se eliminó el perfil local. Tu música sigue disponible." : @"No se pudo eliminar el perfil."); });
    }]];
    [a addAction:[UIAlertAction actionWithTitle:@"Cerrar" style:UIAlertActionStyleCancel handler:nil]];
    [host presentViewController:a animated:YES completion:nil];
}
BOOL SXGoogleSelfTest(void) {
    // RFC 7636, Appendix B. No account, token or Keychain access in tests.
    if (![GChallenge(@"dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk") isEqual:@"E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM"]) return NO;
    NSString *redirect=@"test:/oauth2redirect";
    NSURL *url=[NSURL URLWithString:@"test:/oauth2redirect?scope=email&state=s&code=c"];
    return [GCode(url,redirect,@"s") isEqual:@"c"] && !GCode(url,redirect,@"wrong") &&
           !GCode([NSURL URLWithString:@"test:/oauth2redirect?code=c&state=s&state=s"],redirect,@"s") &&
           !GCode([NSURL URLWithString:@"test://oauth2redirect?code=c&state=s"],redirect,@"s") &&
           !GProfile(@{@"email_verified":@NO}) && !GScheme(@"") && !GScheme(@"client.example.org");
}
