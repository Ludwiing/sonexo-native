// Public OAuth client. No Spotify SDK, audio capture, embedded credentials,
// durable tokens, browser cookies, or token-bearing URLs in the app's logs.
#import "SXBridge.h"
#import <AuthenticationServices/AuthenticationServices.h>
#import <CommonCrypto/CommonDigest.h>
#import <Security/Security.h>
#import <math.h>

static NSString *const SPScheme = @"isonexo-spotify";
static NSString *const SPRedirect = @"isonexo-spotify://callback";
static NSString *const SPPlayback = @"user-read-playback-state user-modify-playback-state";
static NSString *const SPExport = @"playlist-modify-private";
static NSString *const SPClientKey = @"SXSpotify.PublicClientID";
static NSDictionary *SPDict(id d) { return [d isKindOfClass:NSDictionary.class] ? d : @{}; }
static NSArray *SPRows(id l) { return [l isKindOfClass:NSArray.class] ? l : @[]; }
static NSString *SPString(id v) { return [v isKindOfClass:NSString.class] ? v : @""; }
static NSInteger SPInt(id v) { return [v isKindOfClass:NSNumber.class] ? [v integerValue] : 0; }
static BOOL SPYes(id v) { return [v isEqual:@YES]; }
static BOOL SPID(id s) {
    NSString *value = SPString(s);
    return value.length == 22 && [value rangeOfString:@"^[a-zA-Z0-9]{22}$" options:NSRegularExpressionSearch].length == 22;
}
static BOOL SPClient(NSString *s) {
    return s.length == 32 && [s rangeOfString:@"^[a-fA-F0-9]{32}$" options:NSRegularExpressionSearch].length == 32;
}
static NSString *SPEncoded(NSData *bytes) {
    return [[[[bytes base64EncodedStringWithOptions:0] stringByReplacingOccurrencesOfString:@"+" withString:@"-"]
        stringByReplacingOccurrencesOfString:@"/" withString:@"_"] stringByReplacingOccurrencesOfString:@"=" withString:@""];
}
static NSString *SPNonce(void) {
    uint8_t bytes[32];
    if (SecRandomCopyBytes(kSecRandomDefault, sizeof bytes, bytes) != errSecSuccess) return nil;
    return SPEncoded([NSData dataWithBytes:bytes length:sizeof bytes]);
}
static NSString *SPChallenge(NSString *s) {
    NSData *data = [s dataUsingEncoding:NSUTF8StringEncoding];
    uint8_t digest[CC_SHA256_DIGEST_LENGTH];
    CC_SHA256(data.bytes,(CC_LONG)data.length,digest);
    return SPEncoded([NSData dataWithBytes:digest length:sizeof digest]);
}
static NSString *SPForm(NSDictionary *params) {
    NSCharacterSet *allowed = [NSCharacterSet characterSetWithCharactersInString:@"0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz-._~"];
    NSMutableArray *items = [NSMutableArray array];
    for (NSString *key in params) [items addObject:[NSString stringWithFormat:@"%@=%@",key,
        [[params[key] description] stringByAddingPercentEncodingWithAllowedCharacters:allowed]]];
    return [items componentsJoinedByString:@"&"];
}
static BOOL SPTicket(id raw) {
    NSString *s = SPString(raw);
    return s.length && s.length <= 8192 &&
        [s rangeOfCharacterFromSet:NSCharacterSet.controlCharacterSet].location == NSNotFound &&
        [s rangeOfCharacterFromSet:NSCharacterSet.whitespaceAndNewlineCharacterSet].location == NSNotFound;
}
static NSString *SPCode(NSURL *returnURL, NSString *state) {
    if (!returnURL || !state.length) return nil;
    NSURLComponents *u = [NSURLComponents componentsWithURL:returnURL resolvingAgainstBaseURL:NO];
    if (![u.scheme isEqual:SPScheme] || ![u.host isEqual:@"callback"] || u.user || u.password ||
        u.path.length || u.port || u.fragment || u.queryItems.count != 2) return nil;
    NSURLQueryItem *a = u.queryItems[0], *b = u.queryItems[1];
    if (![a.name isEqual:@"state"]) { b=u.queryItems[0]; a=u.queryItems[1]; }
    if (![a.name isEqual:@"state"] || ![a.value isEqual:state]) return nil;
    if ([b.name isEqual:@"error"]) return @"";
    return [b.name isEqual:@"code"] && SPTicket(b.value) ? b.value : nil;
}
static NSString *SPDevice(id device, BOOL active) {
    NSDictionary *d = SPDict(device);
    if (!SPTicket(d[@"id"]) || [d[@"id"] length] > 256 || ![d[@"is_restricted"] isEqual:@NO] ||
        (active && !SPYes(d[@"is_active"]))) return nil;
    return d[@"id"];
}
static NSString *SPMatch(NSDictionary *target, NSArray *candidates) {
    NSString *name = SPString(target[@"title"]).lowercaseString, *artist = SPString(target[@"artist"]).lowercaseString;
    NSString *album = SPString(target[@"album"]).lowercaseString;
    if (!name.length || !artist.length) return nil;
    NSMutableSet *ids = [NSMutableSet set], *exact = [NSMutableSet set];
    for (id candidate in candidates) {
        NSDictionary *song = SPDict(candidate);
        if (!SPID(song[@"id"]) || [song[@"is_playable"] isEqual:@NO] ||
            ![name isEqual:SPString(song[@"name"]).lowercaseString]) continue;
        for (id musician in SPRows(song[@"artists"])) {
            if (![artist isEqual:SPString(SPDict(musician)[@"name"]).lowercaseString]) continue;
            NSInteger duration = SPInt(target[@"duration"]), ms = SPInt(song[@"duration_ms"]);
            if (duration > 0 && ms > 0 && fabs((double)duration-ms/1000.)>5.) continue;
            [ids addObject:song[@"id"]];
            if (album.length && [album isEqual:SPString(SPDict(song[@"album"])[@"name"]).lowercaseString])
                [exact addObject:song[@"id"]];
        }
    }
    if (exact.count == 1) return exact.anyObject;
    return ids.count == 1 ? ids.anyObject : nil;
}
static NSString *SPMessage(NSInteger s) {
    switch (s) {
        case 0: return @"No se pudo conectar con Spotify.";
        case 400: return @"Spotify rechazó la solicitud. Comprueba el Client ID y la URI de retorno.";
        case 401: return @"Se venció la sesión. Vuelve a iniciar sesión.";
        case 403: return @"Comprueba Premium, los permisos y los usuarios autorizados en Spotify Dashboard.";
        case 404: return @"Abre Spotify y selecciona un dispositivo disponible.";
        case 429: return @"Spotify limitó las solicitudes. Espera antes de volver a intentar.";
        default: return [NSString stringWithFormat:@"Spotify no completó la solicitud (HTTP %ld).",(long)s];
    }
}

typedef void (^SPReply)(NSDictionary *json,NSInteger status);
@interface SXSpotifyRequest : NSObject <NSURLSessionDataDelegate>
@property(nonatomic,strong) NSMutableData *data;
@property(nonatomic,copy) SPReply reply;
@end
@implementation SXSpotifyRequest
- (void)URLSession:(NSURLSession *)s task:(NSURLSessionTask *)t willPerformHTTPRedirection:(NSHTTPURLResponse *)r newRequest:(NSURLRequest *)q completionHandler:(void (^)(NSURLRequest *))finish {
    finish(nil);
}
- (void)URLSession:(NSURLSession *)s dataTask:(NSURLSessionDataTask *)task didReceiveData:(NSData *)bytes {
    if (self.data.length+bytes.length>1048576) {self.data=nil; [task cancel];}
    else [self.data appendData:bytes];
}
- (void)URLSession:(NSURLSession *)s task:(NSURLSessionTask *)t didCompleteWithError:(NSError *)err {
    NSHTTPURLResponse *response=(NSHTTPURLResponse *)t.response;
    NSInteger status=err?0:response.statusCode;
    id decoded=self.data.length?[NSJSONSerialization JSONObjectWithData:self.data options:0 error:NULL]:nil;
    NSDictionary *value=SPDict(decoded);
    if (status==429) {
        NSInteger delay=[[response valueForHTTPHeaderField:@"Retry-After"] integerValue];
        value=@{@"retry":@(delay>0?delay:60)};
    }
    [s finishTasksAndInvalidate];
    SPReply reply=self.reply; self.reply=nil;
    dispatch_async(dispatch_get_main_queue(),^{reply(value,status);});
}
@end

// Only the public client ID can survive termination. Keep the session in this
// process while the panel is closed. Credentials don't follow library exports.
@interface SXSpotifyPanel : UIViewController <ASWebAuthenticationPresentationContextProviding>
@property(nonatomic,copy) NSString *access;
@property(nonatomic,copy) NSString *refresh;
@property(nonatomic,strong) NSDate *expiry;
@property(nonatomic,strong) NSDate *retry;
@property(nonatomic) BOOL canExport;
@property(nonatomic) BOOL busy;
@property(nonatomic,strong) ASWebAuthenticationSession *auth;
@property(nonatomic,strong) NSURLSessionDataTask *task;
@property(nonatomic,strong) NSDictionary *state;
@property(nonatomic,strong) UILabel *notice;
@property(nonatomic,strong) UILabel *song;
@property(nonatomic,strong) UILabel *time;
@property(nonatomic,strong) UILabel *volumeTitle;
@property(nonatomic,strong) UITextField *client;
@property(nonatomic,strong) UIStackView *controls;
@property(nonatomic,strong) UIStackView *signin;
@property(nonatomic,strong) UISlider *seek;
@property(nonatomic,strong) UISlider *volume;
@property(nonatomic,strong) UIButton *toggle;
@property(nonatomic,strong) UIButton *link;
@property(nonatomic,strong) NSTimer *poll;
@property(nonatomic) NSUInteger epoch;
@end

@implementation SXSpotifyPanel
- (ASPresentationAnchor)presentationAnchorForWebAuthenticationSession:(ASWebAuthenticationSession *)session { return self.view.window; }
- (void)clear {
    self.access=nil; self.refresh=nil; self.expiry=nil; self.canExport=NO; self.state=nil;
}
- (void)stop {
    self.epoch++;
    [self.task cancel]; self.task=nil;
    [self.auth cancel]; self.auth=nil;
    self.busy=NO;
    self.client.enabled=YES;
    [self.poll invalidate]; self.poll=nil;
}
- (void)close { [self stop]; [self dismissViewControllerAnimated:YES completion:nil]; }
- (void)logout {
    [self stop]; [self clear];
    [self finish:@"Sesión cerrada en iSonexo. Puedes retirar el permiso desde tu cuenta de Spotify."];
}
- (void)finish:(NSString *)message {
    self.busy=NO;
    self.client.enabled=YES;
    self.notice.text=message;
    [self draw];
}
- (BOOL)begin {
    if (self.busy) return NO;
    if ([SXCall(@"options",nil)[@"offline"] boolValue]) {
        [self finish:@"Desactiva el modo sin conexión para usar Spotify Connect."]; return NO;
    }
    if (self.retry.timeIntervalSinceNow>0) {
        [self finish:[NSString stringWithFormat:@"Spotify solicita una pausa de %.0f s.",ceil(self.retry.timeIntervalSinceNow)]]; return NO;
    }
    self.busy=YES;
    self.client.enabled=NO;
    return YES;
}
- (void)send:(NSMutableURLRequest *)request reply:(SPReply)reply {
    NSUInteger epoch=self.epoch;
    SXSpotifyRequest *delegate=[SXSpotifyRequest new];
    delegate.data=[NSMutableData data];
    delegate.reply=^(NSDictionary *json,NSInteger status) {
        if (self.epoch != epoch) return;
        self.task=nil;
        if (status==429) self.retry=[NSDate dateWithTimeIntervalSinceNow:SPInt(json[@"retry"])];
        reply(json,status);
    };
    NSURLSessionConfiguration *cfg=NSURLSessionConfiguration.ephemeralSessionConfiguration;
    cfg.URLCache=nil; cfg.URLCredentialStorage=nil; cfg.HTTPCookieStorage=nil;
    cfg.timeoutIntervalForRequest=12; cfg.timeoutIntervalForResource=16;
    NSURLSession *s=[NSURLSession sessionWithConfiguration:cfg delegate:delegate delegateQueue:nil];
    self.task=[s dataTaskWithRequest:request];
    [self.task resume];
}
- (void)exchange:(NSDictionary *)form export:(BOOL)exporting next:(void (^)(void))next {
    NSMutableURLRequest *q=[NSMutableURLRequest requestWithURL:[NSURL URLWithString:@"https://accounts.spotify.com/api/token"]];
    q.HTTPMethod=@"POST";
    q.HTTPBody=[SPForm(form) dataUsingEncoding:NSUTF8StringEncoding];
    [q setValue:@"application/x-www-form-urlencoded" forHTTPHeaderField:@"Content-Type"];
    BOOL renew=[form[@"grant_type"] isEqual:@"refresh_token"];
    [self send:q reply:^(NSDictionary *json, NSInteger status){
        if (status!=200) {
            BOOL expired=[json[@"error"] isEqual:@"invalid_grant"];
            if (expired && renew) [self clear];
            [self finish:SPMessage(expired?401:status)]; return;
        }
        NSString *token=json[@"access_token"], *refresh=json[@"refresh_token"];
        NSInteger ttl=SPInt(json[@"expires_in"]);
        NSSet *scopes=[NSSet setWithArray:[SPString(json[@"scope"]) componentsSeparatedByString:@" "]];
        if (!SPTicket(token) || (refresh && !SPTicket(refresh)) || ttl<=0 || ttl>86400 ||
            ![SPString(json[@"token_type"]).lowercaseString isEqual:@"bearer"] ||
            ((!renew || json[@"scope"]) && (![scopes containsObject:@"user-read-playback-state"] ||
                                            ![scopes containsObject:@"user-modify-playback-state"]))) {
            [self finish:@"Spotify no confirmó el permiso de reproducción."]; return;
        }
        self.access=token;
        if (!renew || refresh) self.refresh=refresh;
        self.expiry=[NSDate dateWithTimeIntervalSinceNow:MAX(1,ttl-45)];
        if (!renew || json[@"scope"]) self.canExport=[scopes containsObject:SPExport];
        if (exporting && !self.canExport) { [self finish:@"Sin permiso para crear listas privadas."]; return; }
        next();
    }];
}
- (void)authorize:(BOOL)exporting {
    if (self.busy) return;
    [self.client resignFirstResponder];
    NSString *client=[self.client.text stringByTrimmingCharactersInSet:NSCharacterSet.whitespaceAndNewlineCharacterSet];
    if (!SPClient(client)) { [self finish:@"Escribe el Client ID público de tu aplicación de Spotify."]; return; }
    if (![self begin]) return;
    NSString *state=SPNonce(), *verifier=SPNonce();
    if (!state || !verifier) {[self finish:@"No se pudo iniciar la autorización."]; return;}
    NSString *scope=exporting ? [SPPlayback stringByAppendingFormat:@" %@",SPExport] : SPPlayback;
    NSDictionary *args=@{@"client_id":client, @"redirect_uri":SPRedirect, @"response_type":@"code",
        @"code_challenge_method":@"S256", @"code_challenge":SPChallenge(verifier), @"scope":scope, @"state":state};
    NSURL *url=[NSURL URLWithString:[@"https://accounts.spotify.com/authorize?" stringByAppendingString:SPForm(args)]];
    NSUInteger epoch=self.epoch;
    self.auth=[[ASWebAuthenticationSession alloc] initWithURL:url callbackURLScheme:SPScheme completionHandler:^(NSURL *callback,NSError *error) {
        dispatch_async(dispatch_get_main_queue(), ^{
            if (epoch!=self.epoch) return;
            self.auth=nil;
            NSString *code=SPCode(callback,state);
            if (error || !code.length) {
                [self finish:(error || code) ? @"Inicio de sesión cancelado." : @"Spotify no confirmó la identidad de la solicitud."];
                return;
            }
            [self exchange:@{@"client_id":client,@"grant_type":@"authorization_code",@"redirect_uri":SPRedirect,
                @"code_verifier":verifier,@"code":code} export:exporting next:^{
                    self.client.text=client;
                    [NSUserDefaults.standardUserDefaults setObject:client forKey:SPClientKey];
                    self.state=nil;
                    [self finish:exporting ? @"Permiso concedido. Selecciona de nuevo la lista que quieras enviar." : @"Conectado."];
                    [self reloadRemote];
                }];
        });
    }];
    self.auth.presentationContextProvider=self;
    self.auth.prefersEphemeralWebBrowserSession=YES;
    if (![self.auth start]) { self.auth=nil; [self finish:@"No se pudo abrir la autorización de Spotify."]; }
}
- (void)login { [self authorize:NO]; }
- (void)api:(NSString *)method path:(NSString *)path params:(NSDictionary *)params body:(NSDictionary *)body reply:(SPReply)reply {
    if (!self.access) { [self finish:SPMessage(401)]; return; }
    if (self.expiry.timeIntervalSinceNow<=0) {
        if (!self.refresh) { [self clear]; [self finish:SPMessage(401)]; return; }
        [self exchange:@{@"client_id":self.client.text, @"grant_type":@"refresh_token",@"refresh_token":self.refresh}
                export:NO next:^{ [self api:method path:path params:params body:body reply:reply]; }];
        return;
    }
    NSString *raw=[@"https://api.spotify.com/v1/" stringByAppendingString:path];
    if (params.count) raw=[raw stringByAppendingFormat:@"?%@",SPForm(params)];
    NSMutableURLRequest *q=[NSMutableURLRequest requestWithURL:[NSURL URLWithString:raw]];
    q.HTTPMethod=method;
    [q setValue:[@"Bearer " stringByAppendingString:self.access] forHTTPHeaderField:@"Authorization"];
    if (body) {
        [q setValue:@"application/json" forHTTPHeaderField:@"Content-Type"];
        q.HTTPBody=[NSJSONSerialization dataWithJSONObject:body options:0 error:NULL];
    }
    [self send:q reply:^(NSDictionary *json,NSInteger status){
        if (status==401) [self clear];
        reply(json,status);
    }];
}
- (void)reloadRemote {
    if (!self.access || self.seek.tracking || self.volume.tracking || ![self begin]) return;
    [self api:@"GET" path:@"me/player" params:nil body:nil reply:^(NSDictionary *json,NSInteger status){
        self.state=status==200 ? json : nil;
        NSString *message=status==204 ? @"Inicia Spotify en un dispositivo o selecciona uno." : SPMessage(status);
        if (status==200) message=SPDevice(json[@"device"],YES) ? @"Spotify Connect" : @"No hay ningún dispositivo activo que se pueda controlar.";
        [self finish:message];
    }];
}
- (void)updated:(NSInteger)status {
    [self finish:status==204 ? @"Solicitud enviada a Spotify." : SPMessage(status)];
    if (status!=204) return;
    NSUInteger generation=self.epoch;
    dispatch_after(dispatch_time(DISPATCH_TIME_NOW, 700*NSEC_PER_MSEC),dispatch_get_main_queue(),^{
        if (generation==self.epoch && self.view.window && !self.presentedViewController) [self reloadRemote];
    });
}
- (void)devices {
    if (![self begin]) return;
    [self api:@"GET" path:@"me/player/devices" params:nil body:nil reply:^(NSDictionary *json,NSInteger status){
        if (status!=200) { [self finish:SPMessage(status)]; return; }
        UIAlertController *sheet=[UIAlertController alertControllerWithTitle:@"Dispositivos" message:@"Selecciona dónde continuar con Spotify. Solo aparecen equipos disponibles sin restricciones." preferredStyle:UIAlertControllerStyleActionSheet];
        NSUInteger count=0;
        for (id raw in SPRows(json[@"devices"])) {
            NSString *device=SPDevice(raw,NO);
            if (!device) continue;
            count++;
            BOOL active=SPYes(raw[@"is_active"]);
            NSString *name=[NSString stringWithFormat:@"%@%@ · %@",active ? @"✓  " : @"",SPString(raw[@"name"]),SPString(raw[@"type"])];
            [sheet addAction:[UIAlertAction actionWithTitle:name style:UIAlertActionStyleDefault handler:^(UIAlertAction *a){
                if (active) { [self reloadRemote]; return; }
                if (![self begin]) return;
                [self api:@"PUT" path:@"me/player" params:nil body:@{@"device_ids":@[device], @"play":@NO} reply:^(NSDictionary *json,NSInteger status){[self updated:status];}];
            }]];
        }
        if (!count) { [self finish:SPMessage(404)]; return; }
        [self finish:@"Elige un dispositivo."];
        [self showSheet:sheet];
    }];
}
- (void)showSheet:(UIAlertController *)sheet {
    [sheet addAction:[UIAlertAction actionWithTitle:@"Cancelar" style:UIAlertActionStyleCancel handler:nil]];
    sheet.popoverPresentationController.sourceView=self.view;
    sheet.popoverPresentationController.sourceRect=CGRectMake(CGRectGetMidX(self.view.bounds),CGRectGetMidY(self.view.bounds),1,1);
    sheet.popoverPresentationController.permittedArrowDirections=0;
    [self presentViewController:sheet animated:YES completion:nil];
}
// Check device and recording again just before every operation. No delayed
// controls to a different active player and no automatic retries of a write.
- (void)command:(NSString *)cmd extra:(NSDictionary *)extra target:(NSString *)target {
    NSString *device=SPDevice(self.state[@"device"],YES);
    NSString *item=SPString(SPDict(self.state[@"item"])[@"id"]);
    if (!device) { [self finish:SPMessage(404)]; return; }
    [self api:@"GET" path:@"me/player" params:nil body:nil reply:^(NSDictionary *json,NSInteger status){
        if (status!=200) {self.state=nil; [self finish:SPMessage(status==204 ? 404 : status)]; return;}
        self.state=json;
        if (![device isEqual:SPDevice(json[@"device"],YES)] ||
            ![item isEqual:SPString(SPDict(json[@"item"])[@"id"])]) {
            [self finish:@"Cambió la pista o el dispositivo. Revisa la selección."]; return;
        }
        NSMutableDictionary *params=[@{@"device_id":device} mutableCopy];
        if (extra) [params addEntriesFromDictionary:extra];
        BOOL skip=[cmd isEqual:@"next"] || [cmd isEqual:@"previous"];
        NSDictionary *payload=target ? @{@"uris":@[[@"spotify:track:" stringByAppendingString:target]],@"position_ms":@0} : nil;
        [self api:skip?@"POST":@"PUT" path:[@"me/player/" stringByAppendingString:cmd] params:params body:payload reply:^(NSDictionary *response,NSInteger code){
            if (target && code==204) SXCall(@"pause",nil);
            [self updated:code];
        }];
    }];
}
- (void)togglePlay { if ([self begin]) [self command:SPYes(self.state[@"is_playing"])?@"pause":@"play" extra:nil target:nil]; }
- (void)next { if ([self begin]) [self command:@"next" extra:nil target:nil]; }
- (void)previous { if ([self begin]) [self command:@"previous" extra:nil target:nil]; }
- (void)seekEnd { if ([self begin]) [self command:@"seek" extra:@{@"position_ms":@(lroundf(self.seek.value))} target:nil]; }
- (void)volumeEnd { if ([self begin]) [self command:@"volume" extra:@{@"volume_percent":@(lroundf(self.volume.value))} target:nil]; }
- (void)playSelected {
    NSDictionary *t=SXTrack();
    if (!SPDevice(self.state[@"device"],YES)) { [self finish:SPMessage(404)]; return; }
    if (self.busy) return;
    if (SPYes(t[@"video"])) { [self finish:@"Cierra el video antes de cambiar a Spotify."]; return; }
    NSString *trackID=SPID(t[@"spotify"]) ? t[@"spotify"] : nil;
    NSString *reason=trackID ? @"Se enviará el identificador a Spotify." : @"Se buscarán el título y el artista en Spotify. Solo se reproducirá una coincidencia exacta.";
    NSString *message=[NSString stringWithFormat:@"%@ · %@\n\n%@",t[@"title"],t[@"artist"],reason];
    UIAlertController *a=[UIAlertController alertControllerWithTitle:@"¿Reproducir en el dispositivo activo?" message:message preferredStyle:UIAlertControllerStyleAlert];
    [a addAction:[UIAlertAction actionWithTitle:@"Cancelar" style:UIAlertActionStyleCancel handler:nil]];
    [a addAction:[UIAlertAction actionWithTitle:@"Reproducir" style:UIAlertActionStyleDefault handler:^(UIAlertAction *action){
        if (![self begin]) return;
        if (trackID) { [self command:@"play" extra:nil target:trackID]; return; }
        NSString *q=[NSString stringWithFormat:@"%@ %@",t[@"title"],t[@"artist"]];
        [self api:@"GET" path:@"search" params:@{@"q":q,@"type":@"track",@"limit":@10} body:nil reply:^(NSDictionary *json,NSInteger status){
            if (status!=200) { [self finish:SPMessage(status)]; return; }
            NSString *idFound=SPMatch(t,SPRows(SPDict(json[@"tracks"])[@"items"]));
            if (!idFound) { [self finish:@"No hay una coincidencia única de título y artista."]; return; }
            [self command:@"play" extra:nil target:idFound];
        }];
    }]];
    [self presentViewController:a animated:YES completion:nil];
}
- (void)privateList {
    if (self.busy) return;
    if (!self.canExport) {
        UIAlertController *a=[UIAlertController alertControllerWithTitle:@"Permiso adicional" message:@"Spotify pedirá permiso para modificar listas privadas. Vuelve a pulsar Exportar para elegir una lista y confirmar su creación." preferredStyle:UIAlertControllerStyleAlert];
        [a addAction:[UIAlertAction actionWithTitle:@"Cancelar" style:UIAlertActionStyleCancel handler:nil]];
        [a addAction:[UIAlertAction actionWithTitle:@"Autorizar en Spotify" style:UIAlertActionStyleDefault handler:^(UIAlertAction *action){ [self authorize:YES]; }]];
        [self presentViewController:a animated:YES completion:nil];
        return;
    }
    UIAlertController *a=[UIAlertController alertControllerWithTitle:@"Crear lista privada" message:@"Se incluirán pistas con identificador de Spotify. No se transferirán archivos de audio." preferredStyle:UIAlertControllerStyleActionSheet];
    NSMutableArray *lists=[SXPlaylists() mutableCopy];
    [lists insertObject:@{@"title":@"Guardados de iSonexo",@"tracks":SXSavedTracks()} atIndex:0];
    for (NSDictionary *list in lists) {
        if (![list[@"tracks"] count]) continue;
        [a addAction:[UIAlertAction actionWithTitle:list[@"title"] style:UIAlertActionStyleDefault handler:^(UIAlertAction *action){
            [self reviewList:list];
        }]];
    }
    if (!a.actions.count) { [self finish:@"No tienes listas ni canciones guardadas."]; return; }
    [self showSheet:a];
}
- (void)reviewList:(NSDictionary *)list {
    NSMutableOrderedSet *unique=[NSMutableOrderedSet orderedSet];
    for (NSDictionary *t in list[@"tracks"]) if (SPID(t[@"spotify"])) [unique addObject:[@"spotify:track:" stringByAppendingString:t[@"spotify"]]];
    if (!unique.count) { [self finish:@"Ninguna pista tiene un identificador confirmado de Spotify."]; return; }
    NSString *name=list[@"title"];
    NSString *message=[NSString stringWithFormat:@"Se enviarán el nombre «%@» y %lu identificadores únicos de %lu pistas a la cuenta autorizada. Se omitirán los duplicados y las canciones sin identificador.",name,(unsigned long)unique.count,(unsigned long)[list[@"tracks"] count]];
    UIAlertController *a=[UIAlertController alertControllerWithTitle:@"¿Crear una lista privada en Spotify?" message:message preferredStyle:UIAlertControllerStyleAlert];
    [a addAction:[UIAlertAction actionWithTitle:@"Cancelar" style:UIAlertActionStyleCancel handler:nil]];
    [a addAction:[UIAlertAction actionWithTitle:@"Crear lista" style:UIAlertActionStyleDefault handler:^(UIAlertAction *action){
        if (![self begin]) return;
        [self api:@"POST" path:@"me/playlists" params:nil body:@{@"name":name,@"public":@NO} reply:^(NSDictionary *json,NSInteger status){
            if (status!=201 || !SPID(json[@"id"])) {
                [self finish:status==201 ? @"Spotify creó una lista sin identificador utilizable. Comprueba tu cuenta." : SPMessage(status)];
                return;
            }
            [self fillList:json[@"id"] uris:unique.array index:0];
        }];
    }]];
    [self presentViewController:a animated:YES completion:nil];
}
- (void)fillList:(NSString *)pid uris:(NSArray *)uris index:(NSUInteger)i {
    if (i>=uris.count) { [self finish:[NSString stringWithFormat:@"Lista privada creada · %lu canciones.",(unsigned long)i]]; return; }
    NSUInteger size=MIN(100,uris.count-i);
    self.notice.text=[NSString stringWithFormat:@"Guardando en Spotify · %lu de %lu",(unsigned long)i,(unsigned long)uris.count];
    [self api:@"POST" path:[NSString stringWithFormat:@"playlists/%@/items",pid] params:nil body:@{@"uris":[uris subarrayWithRange:NSMakeRange(i,size)]} reply:^(NSDictionary *json,NSInteger status){
        if (status!=201) {
            [self finish:[NSString stringWithFormat:@"Lista creada. Se confirmaron %lu canciones. %@",(unsigned long)i,SPMessage(status)]];
            return;
        }
        [self fillList:pid uris:uris index:i+size];
    }];
}
- (UILabel *)label:(NSString *)text {
    UILabel *l=[UILabel new]; l.text=text;
    l.font=[UIFont preferredFontForTextStyle:UIFontTextStyleBody];
    l.adjustsFontForContentSizeCategory=YES; l.numberOfLines=0;
    return l;
}
- (UIButton *)button:(NSString *)title action:(SEL)sel {
    UIButton *b=[UIButton buttonWithType:UIButtonTypeSystem];
    [b setTitle:title forState:UIControlStateNormal];
    b.backgroundColor=UIColor.secondarySystemGroupedBackgroundColor;
    b.titleLabel.font=[UIFont preferredFontForTextStyle:UIFontTextStyleHeadline];
    b.titleLabel.numberOfLines=0;
    b.layer.cornerRadius=12;
    [b.heightAnchor constraintGreaterThanOrEqualToConstant:46].active=YES;
    [b addTarget:self action:sel forControlEvents:UIControlEventTouchUpInside];
    return b;
}
- (UIStackView *)stack:(NSArray *)views {
    UIStackView *s=[[UIStackView alloc] initWithArrangedSubviews:views];
    s.axis=UILayoutConstraintAxisVertical; s.spacing=13;
    return s;
}
- (UISlider *)slider:(NSString *)name selector:(SEL)sel {
    UISlider *s=[UISlider new]; s.accessibilityLabel=name; s.continuous=NO;
    [s addTarget:self action:sel forControlEvents:UIControlEventValueChanged];
    return s;
}
- (void)dashboard {
    [UIApplication.sharedApplication openURL:[NSURL URLWithString:@"https://developer.spotify.com/dashboard"] options:@{} completionHandler:nil];
}
- (void)copyURI { UIPasteboard.generalPasteboard.string=SPRedirect; [self finish:@"URI de retorno copiada."]; }
- (void)viewDidLoad {
    [super viewDidLoad];
    self.title=@"Spotify Connect";
    self.navigationItem.rightBarButtonItem=[[UIBarButtonItem alloc] initWithBarButtonSystemItem:UIBarButtonSystemItemDone target:self action:@selector(close)];
    self.view.backgroundColor=UIColor.systemGroupedBackgroundColor;
    UIScrollView *scroll=[UIScrollView new];
    scroll.keyboardDismissMode=UIScrollViewKeyboardDismissModeOnDrag;
    scroll.translatesAutoresizingMaskIntoConstraints=NO;
    [self.view addSubview:scroll];
    self.notice=[self label:@"Control remoto para Spotify Premium."];
    self.notice.textColor=UIColor.systemGreenColor;
    UILabel *intro=[self label:@"En Spotify Dashboard crea o abre tu aplicación de Web API. Añade esta URI exacta en Redirect URIs y guarda los cambios."];
    UILabel *uri=[self label:SPRedirect]; uri.font=[UIFont monospacedSystemFontOfSize:15 weight:UIFontWeightMedium];
    uri.textAlignment=NSTextAlignmentCenter;
    self.client=[UITextField new]; self.client.borderStyle=UITextBorderStyleRoundedRect;
    self.client.placeholder=@"Client ID público";
    self.client.text=[NSUserDefaults.standardUserDefaults stringForKey:SPClientKey];
    self.client.autocorrectionType=UITextAutocorrectionTypeNo;
    self.client.autocapitalizationType=UITextAutocapitalizationTypeNone;
    self.client.keyboardType=UIKeyboardTypeASCIICapable;
    self.client.clearButtonMode=UITextFieldViewModeWhileEditing;
    self.signin=[self stack:@[intro,uri,[self button:@"Copiar URI de retorno" action:@selector(copyURI)],
        [self button:@"Abrir Spotify Dashboard" action:@selector(dashboard)],
        [self label:@"Pega solo el Client ID de tu aplicación. Conserva en privado el Client Secret. Iniciarás sesión en Spotify desde el navegador."],
        self.client,[self button:@"Continuar con Spotify" action:@selector(login)]]];
    self.song=[self label:nil];
    self.song.font=[UIFont preferredFontForTextStyle:UIFontTextStyleTitle2];
    self.time=[self label:nil]; self.time.textColor=UIColor.secondaryLabelColor;
    self.volumeTitle=[self label:@"Volumen"];
    self.seek=[self slider:@"Posición de la pista" selector:@selector(seekEnd)];
    self.volume=[self slider:@"Volumen del dispositivo" selector:@selector(volumeEnd)];
    self.volume.maximumValue=100;
    self.toggle=[self button:@"Reanudar" action:@selector(togglePlay)];
    UIButton *previous=[self button:@"⏮" action:@selector(previous)]; previous.accessibilityLabel=@"Anterior";
    UIButton *next=[self button:@"⏭" action:@selector(next)]; next.accessibilityLabel=@"Siguiente";
    UIStackView *transport=[self stack:@[previous,self.toggle,next]];
    transport.axis=UILayoutConstraintAxisHorizontal; transport.distribution=UIStackViewDistributionFillEqually;
    self.link=[self button:@"Reproducir selección de iSonexo" action:@selector(playSelected)];
    UIButton *logout=[self button:@"Cerrar sesión" action:@selector(logout)]; logout.tintColor=UIColor.systemRedColor;
    self.controls=[self stack:@[self.song,self.time,self.seek,transport,self.volumeTitle,self.volume,
        [self button:@"Dispositivos" action:@selector(devices)],self.link,
        [self button:@"Actualizar estado" action:@selector(reloadRemote)],
        [self button:@"Exportar lista privada" action:@selector(privateList)],logout]];
    UILabel *detail=[self label:@"Spotify reproduce la música en el equipo activo. Este panel solo controla ese equipo. Las credenciales se mantienen en memoria hasta cerrar sesión o terminar la app."];
    detail.font=[UIFont preferredFontForTextStyle:UIFontTextStyleFootnote]; detail.textColor=UIColor.secondaryLabelColor;
    UIStackView *stack=[self stack:@[self.notice,self.signin,self.controls,detail]];
    stack.translatesAutoresizingMaskIntoConstraints=NO;
    [scroll addSubview:stack];
    UILayoutGuide *safe=self.view.safeAreaLayoutGuide,*g=scroll.contentLayoutGuide;
    [NSLayoutConstraint activateConstraints:@[
        [scroll.topAnchor constraintEqualToAnchor:safe.topAnchor],
        [scroll.leadingAnchor constraintEqualToAnchor:safe.leadingAnchor],
        [scroll.trailingAnchor constraintEqualToAnchor:safe.trailingAnchor],
        [scroll.bottomAnchor constraintEqualToAnchor:self.view.keyboardLayoutGuide.topAnchor],
        [stack.topAnchor constraintEqualToAnchor:g.topAnchor constant:20],
        [stack.bottomAnchor constraintEqualToAnchor:g.bottomAnchor constant:-20],
        [stack.leadingAnchor constraintEqualToAnchor:g.leadingAnchor constant:20],
        [stack.trailingAnchor constraintEqualToAnchor:g.trailingAnchor constant:-20],
        [stack.widthAnchor constraintEqualToAnchor:scroll.frameLayoutGuide.widthAnchor constant:-40]
    ]];
    [self draw];
}
- (void)viewDidAppear:(BOOL)animated {
    [super viewDidAppear:animated];
    [self.poll invalidate];
    __weak SXSpotifyPanel *weakPanel=self;
    self.poll=[NSTimer scheduledTimerWithTimeInterval:10 repeats:YES block:^(NSTimer *timer){
        SXSpotifyPanel *p=weakPanel;
        if (p.access && p.view.window && !p.presentedViewController && UIApplication.sharedApplication.applicationState==UIApplicationStateActive) [p reloadRemote];
    }];
    if (self.access) { self.state=nil; [self draw]; [self reloadRemote]; }
}
- (void)viewDidDisappear:(BOOL)animated {
    [super viewDidDisappear:animated];
    if (!self.auth && !self.presentedViewController) [self stop];
}
- (void)draw {
    BOOL signedIn=self.access.length>0;
    self.controls.hidden=!signedIn; self.signin.hidden=signedIn;
    if (!signedIn) return;
    NSDictionary *item=SPDict(self.state[@"item"]),*device=SPDict(self.state[@"device"]);
    BOOL active=SPDevice(device,YES)!=nil;
    NSString *name=SPString(item[@"name"]);
    NSString *artist=SPString(SPDict(SPRows(item[@"artists"]).firstObject)[@"name"]);
    self.song.text=name.length ? [NSString stringWithFormat:@"%@\n%@",name,artist] : @"Sin pista activa";
    NSInteger t=MAX(0,SPInt(self.state[@"progress_ms"])), duration=MAX(0,SPInt(item[@"duration_ms"]));
    self.time.text=[NSString stringWithFormat:@"%@  ·  %ld:%02ld / %ld:%02ld",SPString(device[@"name"]),
                   (long)(t/60000),(long)(t/1000%60),(long)(duration/60000),(long)(duration/1000%60)];
    if (!self.seek.tracking) { self.seek.maximumValue=MAX(1,duration-1); self.seek.value=t; }
    BOOL volume=active && SPYes(device[@"supports_volume"]) && [device[@"volume_percent"] isKindOfClass:NSNumber.class];
    self.volume.enabled=volume;
    if (!self.volume.tracking) self.volume.value=SPInt(device[@"volume_percent"]);
    self.volumeTitle.text=volume ? [NSString stringWithFormat:@"Volumen · %.0f %%",self.volume.value] : @"Ajusta el volumen en el equipo activo.";
    self.seek.enabled=active && duration>0;
    self.toggle.enabled=active;
    [self.toggle setTitle:SPYes(self.state[@"is_playing"])?@"Pausar":@"Reanudar" forState:UIControlStateNormal];
    self.link.enabled=active;
}
@end

void SXShowSpotify(UIViewController *host) {
    static SXSpotifyPanel *panel;
    if (!panel) panel=[SXSpotifyPanel new];
    if (panel.viewIfLoaded.window) return;
    // Reuse the same navigation controller as well as the panel. UIKit owns
    // child membership even after dismissing the modal controller.
    static UINavigationController *nav;
    if (!nav) nav=[[UINavigationController alloc] initWithRootViewController:panel];
    nav.overrideUserInterfaceStyle=UIUserInterfaceStyleDark;
    nav.view.tintColor=UIColor.systemGreenColor;
    nav.modalPresentationStyle=UIModalPresentationFormSheet;
    [host presentViewController:nav animated:YES completion:nil];
}

BOOL SXSpotifySelfTest(void) {
    NSString *v=@"dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk";
    if (![SPChallenge(v) isEqual:@"E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM"]) return NO;
    if (![SPCode([NSURL URLWithString:@"isonexo-spotify://callback?code=abc%2Bdef&state=123"],@"123") isEqual:@"abc+def"]) return NO;
    for (NSString *raw in @[@"isonexo-spotify://other?code=x&state=123", @"isonexo-spotify://callback?code=x&state=wrong",
                            @"isonexo-spotify://callback?state=123&state=123", @"isonexo-spotify://callback?state=123&code=x&code=y",
                            @"isonexo-spotify://callback?state=123&code=x#bad", @"https://callback?state=123&code=x"]) {
        if (SPCode([NSURL URLWithString:raw],@"123")) return NO;
    }
    if (SPDevice(@{@"id":@"d",@"is_active":@YES,@"is_restricted":@YES},YES) ||
        SPDevice(@{@"id":@"d",@"is_active":@NO,@"is_restricted":@NO},YES) ||
        !SPDevice(@{@"id":@"d",@"is_active":@YES,@"is_restricted":@NO},YES)) return NO;
    NSDictionary *t=@{@"title":@"Song",@"artist":@"Singer"};
    NSDictionary *candidate=@{@"name":@"Song",@"artists":@[@{@"name":@"Singer"}],@"id":@"1234567890123456789012"};
    NSMutableDictionary *other=candidate.mutableCopy;other[@"id"]=@"1234567890123456789013";
    return [SPMatch(t,@[candidate]) isEqual:candidate[@"id"]] && !SPMatch(t,@[candidate,other]) && !SPMatch(t,@[NSNull.null]);
}
