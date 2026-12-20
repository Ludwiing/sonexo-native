// GitHub App device flow. Desktop Gist or an explicitly selected personal private repository.
// All library accesses, callbacks and state transitions run on the main thread.
#import "SXBridge.h"
#import <Security/Security.h>

@interface SXGitCrypto : NSObject
+ (NSData *)newKey;
+ (NSString *)codeForKey:(NSData *)key;
+ (NSData *)keyForCode:(NSString *)code;
+ (NSDictionary *)open:(NSData *)text key:(NSData *)key owner:(uint64_t)owner settings:(BOOL)settings;
+ (NSData *)seal:(NSDictionary *)music key:(NSData *)key owner:(uint64_t)owner settings:(BOOL)settings;
+ (NSDictionary *)merge:(NSDictionary *)remote owner:(uint64_t)owner tracks:(NSArray *)tracks galaxies:(NSArray *)maps playlists:(NSArray *)lists;
@end

static NSString *const appID = @"Iv23liT7akoqyj7Egsma";
static NSString *const libraryName = @"sonexo-library-v1.json";
static NSString *const settingsName = @"sonexo-settings-v1.json";
static NSString *const gistName = @"Sonexo Native library";
static NSString *const tokenURL = @"https://github.com/login/oauth/access_token";
static NSString *const verifyURL = @"https://github.com/login/device";
static NSString *const api = @"https://api.github.com";
static NSString *const sessionSlot = @"github.session";
static NSString *const autoPref = @"github.sync.owner";
static BOOL matches(id s, NSString *pattern) {
    return [s isKindOfClass:NSString.class] && [s rangeOfString:pattern options:NSRegularExpressionSearch].length == [s length] && [s length] > 0;
}
static NSMutableDictionary *query(NSString *slot) {
    return [@{(__bridge id)kSecClass:(__bridge id)kSecClassGenericPassword,
        (__bridge id)kSecAttrService:@"app.sonexo.ludwiing.isonexo.github",
        (__bridge id)kSecAttrAccount:slot} mutableCopy];
}
static NSData *secret(NSString *slot) {
    NSMutableDictionary *q=query(slot);
    q[(__bridge id)kSecReturnData]=@YES;
    CFTypeRef value=NULL;
    if (SecItemCopyMatching((__bridge CFDictionaryRef)q,&value)!=errSecSuccess) return nil;
    return CFBridgingRelease(value);
}
static BOOL saveSecret(NSString *slot, NSData *value) {
    NSMutableDictionary *q=query(slot);
    if (!value) {
        OSStatus err=SecItemDelete((__bridge CFDictionaryRef)q);
        return err==errSecSuccess || err==errSecItemNotFound;
    }
    NSDictionary *attrs=@{(__bridge id)kSecValueData:value,
        (__bridge id)kSecAttrAccessible:(__bridge id)kSecAttrAccessibleWhenUnlockedThisDeviceOnly};
    OSStatus err=SecItemUpdate((__bridge CFDictionaryRef)q,(__bridge CFDictionaryRef)attrs);
    if (err==errSecItemNotFound) {
        [q addEntriesFromDictionary:attrs];
        err=SecItemAdd((__bridge CFDictionaryRef)q,NULL);
    }
    return err==errSecSuccess;
}
static NSArray *identity(NSDictionary *t) { return @[t[@"artist"] ?: @"", t[@"title"] ?: @"", t[@"album"] ?: @""]; }
static BOOL loadMusic(NSDictionary *music) {
    NSArray *tracks=music[@"tracks"];
    if (!music) return YES;
    if (SXImportTracks(tracks)<0) return NO;
    NSMutableArray *activity=[NSMutableArray array], *saved=[NSMutableArray array], *maps=[NSMutableArray array], *lists=[NSMutableArray array];
    for (NSDictionary *m in music[@"orbit"]) {
        NSDictionary *song=tracks[[m[@"track"] unsignedIntegerValue]];
        if ([m[@"saved"] boolValue]) [saved addObject:song];
        [activity addObject:@{@"track":song,@"plays":m[@"plays"],@"liked":m[@"liked"]}];
    }
    NSMutableArray *albums=[NSMutableArray array];
    for (NSNumber *i in music[@"albums"]) {
        NSDictionary *song=tracks[i.unsignedIntegerValue];
        if ([song[@"album_id"] unsignedLongLongValue]) [albums addObject:@[[song[@"album_id"] stringValue]]];
    }
    if (SXImportWebMusic(@{@"version":@1,@"orbit":activity,@"saved":saved,@"albums":albums})<0) return NO;
    NSMutableDictionary *lookup=[NSMutableDictionary dictionary];
    for (NSDictionary *t in SXTracks()) if (![t[@"local"] boolValue] && t[@"id"]) lookup[identity(t)]=t;
    BOOL missing=NO;
    for (NSDictionary *m in music[@"galaxies"]) {
        NSMutableArray *ids=[NSMutableArray array];
        for (NSNumber *index in m[@"tracks"]) {
            NSDictionary *t=lookup[identity(tracks[index.unsignedIntegerValue])];
            if (t[@"id"]) [ids addObject:t[@"id"]];
        }
        if (ids.count != [m[@"tracks"] count]) { missing=YES; continue; }
        NSMutableDictionary *map=[m mutableCopy]; map[@"tracks"]=ids; [maps addObject:map];
    }
    for (NSDictionary *p in music[@"playlists"]) {
        NSMutableArray *songs=[NSMutableArray array];
        for (NSNumber *index in p[@"tracks"]) {
            NSDictionary *t=lookup[identity(tracks[index.unsignedIntegerValue])];
            if (t) [songs addObject:t]; else missing=YES;
        }
        [lists addObject:@{@"title":p[@"name"],@"tracks":songs}];
    }
    return (!maps.count || SXMergeGalaxies(maps)) && (!lists.count || SXImportPlaylists(lists)>=0) && !missing;
}

@interface SXGitHub : UIViewController <NSURLSessionTaskDelegate>
@property(nonatomic,strong) NSURLSession *net;
@property(nonatomic,strong) NSDictionary *auth;
@property(nonatomic) BOOL preferences;
@property(nonatomic,copy) NSString *repository;
@property(nonatomic,strong) NSNumber *repositoryID;
@property(nonatomic,strong) UIStackView *stack;
@property(nonatomic,strong) UILabel *status;
@property(nonatomic,copy) NSString *message;
@property(nonatomic,copy) NSString *userCode;
@property(nonatomic) NSUInteger generation;
@property(nonatomic) BOOL busy;
@property(nonatomic) BOOL sending;
@property(nonatomic) BOOL automatic;
@property(nonatomic) NSTimeInterval lastRun;
@end

@implementation SXGitHub
+ (instancetype)shared {
    static SXGitHub *obj;
    static dispatch_once_t once;
    dispatch_once(&once,^{
        obj=[SXGitHub new];
        NSURLSessionConfiguration *c=NSURLSessionConfiguration.ephemeralSessionConfiguration;
        c.HTTPCookieStorage=nil; c.URLCache=nil; c.URLCredentialStorage=nil; c.timeoutIntervalForResource=35;
        obj.net=[NSURLSession sessionWithConfiguration:c delegate:obj delegateQueue:NSOperationQueue.mainQueue];
        [obj restore];
    });
    return obj;
}
- (void)restore {
    NSData *d=secret(sessionSlot);
    if (d) self.auth=[NSJSONSerialization JSONObjectWithData:d options:0 error:NULL];
    self.repository=self.auth[@"repository"]; self.repositoryID=self.auth[@"repositoryID"];
}
- (void)URLSession:(NSURLSession *)session task:(NSURLSessionTask *)task willPerformHTTPRedirection:(NSHTTPURLResponse *)response newRequest:(NSURLRequest *)request completionHandler:(void (^)(NSURLRequest *))done { done(nil); }
- (void)viewDidLoad {
    [super viewDidLoad];
    self.overrideUserInterfaceStyle=UIUserInterfaceStyleDark;
    self.view.backgroundColor=[UIColor colorWithRed:.035 green:.06 blue:.11 alpha:1];
    self.title=@"Biblioteca de GitHub";
    self.navigationItem.rightBarButtonItem=[[UIBarButtonItem alloc] initWithBarButtonSystemItem:UIBarButtonSystemItemDone target:self action:@selector(closePanel)];
    UIScrollView *scroll=[UIScrollView new]; scroll.translatesAutoresizingMaskIntoConstraints=NO;
    [self.view addSubview:scroll];
    self.stack=[UIStackView new]; self.stack.translatesAutoresizingMaskIntoConstraints=NO;
    self.stack.axis=UILayoutConstraintAxisVertical; self.stack.spacing=16;
    [scroll addSubview:self.stack];
    [NSLayoutConstraint activateConstraints:@[
        [scroll.topAnchor constraintEqualToAnchor:self.view.safeAreaLayoutGuide.topAnchor],
        [scroll.leadingAnchor constraintEqualToAnchor:self.view.leadingAnchor],
        [scroll.trailingAnchor constraintEqualToAnchor:self.view.trailingAnchor],
        [scroll.bottomAnchor constraintEqualToAnchor:self.view.safeAreaLayoutGuide.bottomAnchor],
        [self.stack.topAnchor constraintEqualToAnchor:scroll.contentLayoutGuide.topAnchor constant:22],
        [self.stack.bottomAnchor constraintEqualToAnchor:scroll.contentLayoutGuide.bottomAnchor constant:-22],
        [self.stack.leadingAnchor constraintEqualToAnchor:scroll.contentLayoutGuide.leadingAnchor constant:22],
        [self.stack.trailingAnchor constraintEqualToAnchor:scroll.contentLayoutGuide.trailingAnchor constant:-22],
        [self.stack.widthAnchor constraintEqualToAnchor:scroll.frameLayoutGuide.widthAnchor constant:-44]
    ]];
    [self render];
}
- (void)closePanel { [self dismissViewControllerAnimated:YES completion:nil]; }
- (UILabel *)label:(NSString *)s style:(UIFontTextStyle)style {
    UILabel *l=[UILabel new]; l.numberOfLines=0; l.font=[UIFont preferredFontForTextStyle:style];
    l.adjustsFontForContentSizeCategory=YES; l.text=s; [self.stack addArrangedSubview:l]; return l;
}
- (void)button:(NSString *)title action:(SEL)selector {
    UIButtonConfiguration *cfg=UIButtonConfiguration.tintedButtonConfiguration;
    cfg.title=title; cfg.cornerStyle=UIButtonConfigurationCornerStyleLarge; cfg.baseForegroundColor=UIColor.systemTealColor;
    UIButton *b=[UIButton buttonWithType:UIButtonTypeSystem]; b.configuration=cfg;
    [b addTarget:self action:selector forControlEvents:UIControlEventTouchUpInside];
    [b.heightAnchor constraintGreaterThanOrEqualToConstant:48].active=YES;
    [self.stack addArrangedSubview:b];
}
- (NSString *)slot { return [@"key." stringByAppendingString:[self.auth[@"owner"] stringValue]]; }
- (BOOL)enabled { return [self.auth[@"owner"] isEqual:[NSUserDefaults.standardUserDefaults objectForKey:autoPref]]; }
- (void)render {
    if (!self.stack) return;
    for (UIView *v in self.stack.arrangedSubviews) [v removeFromSuperview];
    NSString *title=self.auth[@"login"] ? [@"@" stringByAppendingString:self.auth[@"login"]] : @"Tu música en otros equipos";
    [self label:title style:UIFontTextStyleTitle2];
    if (self.message.length) self.status=[self label:self.message style:UIFontTextStyleBody];
    if (self.busy) {
        if (self.userCode) {
            [self label:self.userCode style:UIFontTextStyleLargeTitle];
            [self button:@"Autorizar en github.com" action:@selector(verify)];
        }
        [self button:@"Cancelar" action:@selector(cancel)];
        return;
    }
    NSString *storage=self.repository?[NSString stringWithFormat:@"Repositorio privado %@. La copia queda en JSON sin cifrado adicional y los colaboradores pueden leerla.",self.repository]:@"Gist secreto de Sonexo Native. La copia se cifra antes de salir del dispositivo.";
    [self label:storage style:UIFontTextStyleBody];
    [self label:@"Combina guardados, listas y galaxias. No se suben grabaciones, rutas ni el historial local." style:UIFontTextStyleFootnote];
    if (!self.auth) { [self button:@"Continuar con GitHub" action:@selector(login)]; return; }
    [self button:@"Importar de GitHub" action:@selector(pull)];
    [self button:@"Combinar y guardar en GitHub" action:@selector(push)];
    [self button:([self enabled]?@"Desactivar sincronización automática":@"Activar sincronización automática") action:@selector(toggleAuto)];
    [self button:@"Importar preferencias de Desktop" action:@selector(preferencesIn)];
    [self button:@"Enviar preferencias a Desktop" action:@selector(preferencesOut)];
    [self button:self.repository?@"Volver al Gist cifrado":@"Usar mi repositorio privado" action:@selector(destination)];
    if (!self.repository) {
    [self label:@"En otro dispositivo, copia el código desde la biblioteca de GitHub en Sonexo. Guárdalo en privado. Solo tú puedes recuperar el contenido cifrado." style:UIFontTextStyleFootnote];
    [self button:@"Introducir código de vinculación" action:@selector(enter)];
    if (secret(self.slot)) [self button:@"Mostrar mi código privado" action:@selector(reveal)];
    }
    [self button:@"Cerrar sesión" action:@selector(logout)];
}
- (void)finish:(NSString *)text {
    if (!self.auth[@"owner"]) self.auth=nil;
    self.preferences=NO;
    self.generation++; self.message=text; self.busy=NO; self.userCode=nil; self.sending=NO; self.automatic=NO;
    [self render];
}
- (void)cancel { [self finish:@"Operación cancelada. Si ya se envió una copia, comprueba su estado en GitHub."]; }
- (void)logout {
    if (!saveSecret(sessionSlot,nil)) { [self finish:@"Desbloquea el llavero para cerrar sesión."]; return; }
    [NSUserDefaults.standardUserDefaults removeObjectForKey:autoPref]; self.auth=nil; self.repository=nil; self.repositoryID=nil;
    [self finish:@"Sesión cerrada. Tu clave de biblioteca permanece en el llavero de este dispositivo."];
}
- (void)confirm:(NSString *)title details:(NSString *)details action:(void (^)(void))action {
    UIAlertController *a=[UIAlertController alertControllerWithTitle:title message:details preferredStyle:UIAlertControllerStyleAlert];
    [a addAction:[UIAlertAction actionWithTitle:@"Cancelar" style:UIAlertActionStyleCancel handler:nil]];
    [a addAction:[UIAlertAction actionWithTitle:@"Continuar" style:UIAlertActionStyleDefault handler:^(UIAlertAction *_) { action(); }]];
    [self presentViewController:a animated:YES completion:nil];
}
- (void)reveal {
    NSString *code=[SXGitCrypto codeForKey:secret(self.slot)];
    if (!code) return;
    UIAlertController *a=[UIAlertController alertControllerWithTitle:@"Código privado" message:code preferredStyle:UIAlertControllerStyleAlert];
    [a addAction:[UIAlertAction actionWithTitle:@"Ocultar" style:UIAlertActionStyleCancel handler:nil]];
    [self presentViewController:a animated:YES completion:nil];
}
- (void)enter {
    UIAlertController *a=[UIAlertController alertControllerWithTitle:@"Código de tu otro equipo" message:@"Escribe los siete grupos de cuatro caracteres. Se verificará con la copia cifrada antes de sustituir tu clave." preferredStyle:UIAlertControllerStyleAlert];
    [a addTextFieldWithConfigurationHandler:^(UITextField *t){ t.secureTextEntry=YES; t.autocapitalizationType=UITextAutocapitalizationTypeAllCharacters; }];
    __weak UIAlertController *weak=a;
    [a addAction:[UIAlertAction actionWithTitle:@"Cancelar" style:UIAlertActionStyleCancel handler:nil]];
    [a addAction:[UIAlertAction actionWithTitle:@"Vincular e importar" style:UIAlertActionStyleDefault handler:^(UIAlertAction *_){
        NSData *key=[SXGitCrypto keyForCode:weak.textFields.firstObject.text ?: @""];
        if (key) [self sync:NO automatic:NO candidate:key]; else [self finish:@"Código incompleto o incorrecto."];
    }]];
    [self presentViewController:a animated:YES completion:nil];
}
- (void)toggleAuto {
    if (self.enabled) { [NSUserDefaults.standardUserDefaults removeObjectForKey:autoPref]; [self render]; return; }
    [self confirm:@"¿Sincronizar al usar la app?" details:@"Se combinarán los guardados, listas y galaxias con esta cuenta, incluso la música que importes de Sonexo. La combinación agrega datos y no replica eliminaciones." action:^{
        [NSUserDefaults.standardUserDefaults setObject:self.auth[@"owner"] forKey:autoPref];
        [self sync:YES automatic:YES candidate:nil];
    }];
}
- (void)pull { [self sync:NO automatic:NO candidate:nil]; }
- (void)push {
    NSString *message=self.repository?[NSString stringWithFormat:@"Se combinarán las bibliotecas y se confirmará un cambio en %@. El contenido será visible sin cifrado adicional para quienes tengan acceso.",self.repository]:@"Se importará la biblioteca y se publicarán tus guardados, listas y galaxias cifrados en el Gist secreto de esta cuenta. Se conservarán los datos existentes.";
    [self confirm:@"¿Combinar con esta cuenta?" details:message action:^{ [self sync:YES automatic:NO candidate:nil]; }];
}

// No redirects or response-provided URLs. Credentials are attached only to api.github.com.
- (void)request:(NSString *)url method:(NSString *)method data:(id)body completion:(void (^)(id))done {
    BOOL usesAPI=[url hasPrefix:[api stringByAppendingString:@"/"]];
    NSMutableURLRequest *r=[NSMutableURLRequest requestWithURL:[NSURL URLWithString:url]];
    r.HTTPMethod=method;
    [r setValue:@"application/json" forHTTPHeaderField:@"Accept"];
    [r setValue:@"iSonexo/0.6.0" forHTTPHeaderField:@"User-Agent"];
    if (usesAPI) [r setValue:[@"Bearer " stringByAppendingString:self.auth[@"access"]] forHTTPHeaderField:@"Authorization"];
    if ([body isKindOfClass:NSString.class]) {
        [r setValue:@"application/x-www-form-urlencoded" forHTTPHeaderField:@"Content-Type"];
        r.HTTPBody=[body dataUsingEncoding:NSUTF8StringEncoding];
    } else if (body) {
        [r setValue:@"application/json" forHTTPHeaderField:@"Content-Type"];
        r.HTTPBody=[NSJSONSerialization dataWithJSONObject:body options:0 error:NULL];
    }
    NSUInteger generation=self.generation;
    [[self.net dataTaskWithRequest:r completionHandler:^(NSData *bytes,NSURLResponse *response,NSError *error) {
        if (generation != self.generation) return;
        NSInteger code=[(NSHTTPURLResponse *)response statusCode];
        if (!error && code==404 && [method isEqual:@"GET"] && [url containsString:@"/contents/"]) { done(nil); return; }
        if (error || code<200 || code>299 || !bytes || bytes.length>(usesAPI?4000000:16384)) {
            NSString *msg=@"GitHub no confirmó la operación. Comprueba la red y vuelve a leer la copia.";
            if (code==401) msg=@"Tu sesión caducó. Cierra sesión e inicia de nuevo.";
            if (code==403 || code==429) msg=@"GitHub limitó el acceso. Comprueba el permiso para Gists e inténtalo más tarde.";
            [self finish:msg]; return;
        }
        id obj=[NSJSONSerialization JSONObjectWithData:bytes options:0 error:NULL];
        BOOL list=[url hasPrefix:@"https://api.github.com/gists?"];
        if (![obj isKindOfClass:(list?NSArray.class:NSDictionary.class)]) { [self finish:@"Respuesta de GitHub no válida."]; return; }
        done(obj);
    }] resume];
}
- (void)verify { [UIApplication.sharedApplication openURL:[NSURL URLWithString:verifyURL] options:@{} completionHandler:nil]; }
- (void)login {
    self.busy=YES; self.message=@"Solicitando código…"; [self render];
    [self request:@"https://github.com/login/device/code" method:@"POST" data:[@"client_id=" stringByAppendingString:appID] completion:^(id d){
        if (![verifyURL isEqual:d[@"verification_uri"]] || !matches(d[@"user_code"],@"^[A-Z0-9]{4}-[A-Z0-9]{4}$") ||
            !matches(d[@"device_code"],@"^[A-Za-z0-9]{40}$") || ![d[@"expires_in"] isKindOfClass:NSNumber.class] ||
            ![d[@"interval"] isKindOfClass:NSNumber.class]) { [self finish:@"No se pudo verificar el código de acceso."]; return; }
        self.userCode=d[@"user_code"];
        self.message=@"Abre GitHub, introduce este código y vuelve a iSonexo para terminar.";
        [self render];
        [self poll:d[@"device_code"] delay:MAX(5,[d[@"interval"] integerValue]) deadline:[NSDate dateWithTimeIntervalSinceNow:MIN(900,[d[@"expires_in"] integerValue])]];
    }];
}
- (void)poll:(NSString *)device delay:(NSInteger)seconds deadline:(NSDate *)end {
    NSUInteger g=self.generation;
    if (end.timeIntervalSinceNow<=seconds) { [self finish:@"Caducó el código de acceso."]; return; }
    dispatch_after(dispatch_time(DISPATCH_TIME_NOW,seconds*NSEC_PER_SEC),dispatch_get_main_queue(),^{
        if (g!=self.generation) return;
        if (end.timeIntervalSinceNow<=0) { [self finish:@"Caducó el código de acceso."]; return; }
        NSString *data=[NSString stringWithFormat:@"client_id=%@&device_code=%@&grant_type=urn%%3Aietf%%3Aparams%%3Aoauth%%3Agrant-type%%3Adevice_code",appID,device];
        [self request:tokenURL method:@"POST" data:data completion:^(id obj){
            if ([@"authorization_pending" isEqual:obj[@"error"]]) [self poll:device delay:seconds deadline:end];
            else if ([@"slow_down" isEqual:obj[@"error"]]) [self poll:device delay:seconds+5 deadline:end];
            else [self grant:obj candidate:nil];
        }];
    });
}
- (void)grant:(NSDictionary *)obj candidate:(NSData *)candidate {
    NSString *access=obj[@"access_token"], *refresh=obj[@"refresh_token"];
    if (![obj[@"token_type"] isKindOfClass:NSString.class] || [obj[@"token_type"] caseInsensitiveCompare:@"bearer"]!=NSOrderedSame ||
        !matches(access,@"^ghu_[A-Za-z0-9_.-]{12,1020}$") || (refresh && !matches(refresh,@"^ghr_[A-Za-z0-9_.-]{12,1020}$"))) {
        [self finish:@"No se autorizó la sesión. Vuelve a entrar con GitHub."]; return;
    }
    NSMutableDictionary *auth=self.auth?[self.auth mutableCopy]:[NSMutableDictionary dictionary];
    auth[@"access"]=access; auth[@"refresh"]=refresh;
    NSNumber *ttl=obj[@"expires_in"];
    auth[@"expiry"]=[ttl isKindOfClass:NSNumber.class]?@(NSDate.date.timeIntervalSince1970+ttl.doubleValue):nil;
    BOOL renewal=self.auth!=nil;
    self.auth=auth; self.userCode=nil;
    if (renewal && !saveSecret(sessionSlot,[NSJSONSerialization dataWithJSONObject:auth options:0 error:NULL])) {
        [self finish:@"No se pudo guardar la sesión renovada en el llavero."]; return;
    }
    [self verifyAccount:renewal candidate:candidate];
}
- (void)verifyAccount:(BOOL)sync candidate:(NSData *)candidate {
    [self request:[api stringByAppendingString:@"/user"] method:@"GET" data:nil completion:^(id user){
        NSNumber *owner=user[@"id"]; NSString *login=user[@"login"];
        if (![@"User" isEqual:user[@"type"]] || ![owner isKindOfClass:NSNumber.class] || !owner.unsignedLongLongValue || !matches(login,@"^[a-zA-Z0-9-]{1,39}$") ||
            (sync && ![self.auth[@"owner"] isEqual:owner])) {
            [self logout]; [self finish:@"La cuenta no coincide. Se detuvo la sincronización."]; return;
        }
        if (sync) {
            if (self.repository) [self readRepo]; else [self find:1 previous:nil candidate:candidate];
            return;
        }
        NSMutableDictionary *auth=[self.auth mutableCopy]; auth[@"owner"]=owner; auth[@"login"]=login;
        self.auth=auth;
        [NSUserDefaults.standardUserDefaults removeObjectForKey:autoPref];
        if (!saveSecret(sessionSlot,[NSJSONSerialization dataWithJSONObject:auth options:0 error:NULL])) {
            self.auth=nil; [self finish:@"Desbloquea el llavero para guardar la sesión."]; return;
        }
        [self finish:@"Sesión iniciada. Si ya tienes una biblioteca en Desktop, introduce su código de vinculación."];
    }];
}
- (void)sync:(BOOL)upload automatic:(BOOL)automatic candidate:(NSData *)candidate {
    if (self.busy || !self.auth[@"owner"]) return;
    self.lastRun=NSDate.date.timeIntervalSince1970;
    self.busy=YES; self.sending=upload; self.automatic=automatic;
    self.message=@"Verificando cuenta y biblioteca…"; [self render];
    if (self.auth[@"expiry"] && [self.auth[@"expiry"] doubleValue]<=self.lastRun+300) {
        NSString *refresh=self.auth[@"refresh"];
        if (!refresh) { [self finish:@"Tu sesión caducó. Vuelve a iniciar sesión."]; return; }
        NSString *body=[NSString stringWithFormat:@"client_id=%@&grant_type=refresh_token&refresh_token=%@",appID,refresh];
        [self request:tokenURL method:@"POST" data:body completion:^(id grant){ [self grant:grant candidate:candidate]; }];
    } else [self verifyAccount:YES candidate:candidate];
}
- (BOOL)own:(NSDictionary *)gist {
    return [gist isKindOfClass:NSDictionary.class] && [gist[@"public"] isEqual:@NO] &&
        [gistName isEqual:gist[@"description"]] && [gist[@"owner"] isKindOfClass:NSDictionary.class] &&
        [self.auth[@"owner"] isEqual:gist[@"owner"][@"id"]] && matches(gist[@"id"],@"^[a-fA-F0-9]{20,40}$") &&
        [gist[@"files"] isKindOfClass:NSDictionary.class];
}
- (void)find:(NSUInteger)page previous:(NSDictionary *)best candidate:(NSData *)candidate {
    if (page>10) { [self finish:@"Demasiados Gists para identificar la copia sin ambigüedad."]; return; }
    [self request:[NSString stringWithFormat:@"%@/gists?per_page=100&page=%lu",api,(unsigned long)page] method:@"GET" data:nil completion:^(id list) {
        NSDictionary *first=best;
        for (NSDictionary *item in list) {
            if (![self own:item] || ![item[@"created_at"] isKindOfClass:NSString.class]) continue;
            if (!first || [item[@"created_at"] compare:first[@"created_at"]]==NSOrderedAscending) first=item;
        }
        if ([list count]==100) { [self find:page+1 previous:first candidate:candidate]; return; }
        if (!first) {
            if (self.sending && !self.automatic && !self.preferences) [self process:nil candidate:nil];
            else [self finish:@"No hay una biblioteca en Gists. Para crearla, elige Combinar y guardar en GitHub."];
            return;
        }
        [self read:first[@"id"] completion:^(NSDictionary *gist){ [self process:gist candidate:candidate]; }];
    }];
}
- (void)read:(NSString *)identifier completion:(void (^)(NSDictionary *))block {
    [self request:[NSString stringWithFormat:@"%@/gists/%@",api,identifier] method:@"GET" data:nil completion:^(id g){
        if (![self own:g] || ![identifier isEqual:g[@"id"]]) { [self finish:@"No se pudo comprobar el propietario o la privacidad de la biblioteca."]; return; }
        block(g);
    }];
}
- (NSString *)fileName { return self.preferences?settingsName:libraryName; }
- (void)preferencesIn {
    [self confirm:@"¿Importar las preferencias?" details:@"Aplica el reproductor preferido, la continuación automática, el filtro de artista y los ocho pesos de afinidad. El volumen local no cambia." action:^{
        self.preferences=YES; [self sync:NO automatic:NO candidate:nil];
    }];
}
- (void)preferencesOut {
    [self confirm:@"¿Actualizar las preferencias de Desktop?" details:@"Guarda el reproductor, la continuación automática, el filtro de artista y la afinidad en tu destino de GitHub. Se conserva el volumen de Desktop." action:^{
        self.preferences=YES; [self sync:YES automatic:NO candidate:nil];
    }];
}
- (void)destination {
    if (self.repository) { [self selectRepo:nil identity:nil]; return; }
    UIAlertController *a=[UIAlertController alertControllerWithTitle:@"Repositorio personal privado" message:@"Usa un repositorio propio autorizado en Sonexo Native Library. Como en Desktop, los archivos se guardan en JSON sin cifrado adicional. Se desactivará la sincronización automática." preferredStyle:UIAlertControllerStyleAlert];
    [a addTextFieldWithConfigurationHandler:^(UITextField *field) {
        field.placeholder=@"Nombre sin usuario ni URL"; field.autocapitalizationType=UITextAutocapitalizationTypeNone; field.autocorrectionType=UITextAutocorrectionTypeNo;
    }];
    __weak UIAlertController *weak=a;
    [a addAction:[UIAlertAction actionWithTitle:@"Cancelar" style:UIAlertActionStyleCancel handler:nil]];
    [a addAction:[UIAlertAction actionWithTitle:@"Configurar acceso en GitHub" style:UIAlertActionStyleDefault handler:^(UIAlertAction *_){
        [UIApplication.sharedApplication openURL:[NSURL URLWithString:@"https://github.com/apps/sonexo-native-library/installations/new"] options:@{} completionHandler:nil];
    }]];
    [a addAction:[UIAlertAction actionWithTitle:@"Elegir repositorio" style:UIAlertActionStyleDefault handler:^(UIAlertAction *_){
        NSString *name=weak.textFields.firstObject.text;
        if (!matches(name,@"^[A-Za-z0-9_.-]{1,100}$") || [name isEqual:@"."] || [name isEqual:@".."]) { [self finish:@"Nombre de repositorio no válido."]; return; }
        NSString *full=[NSString stringWithFormat:@"%@/%@",self.auth[@"login"],name];
        self.busy=YES; self.message=@"Verificando privacidad…"; [self render];
        [self verifyRepo:full identity:nil completion:^(NSNumber *rid){ [self selectRepo:full identity:rid]; }];
    }]];
    [self presentViewController:a animated:YES completion:nil];
}
- (void)selectRepo:(NSString *)name identity:(NSNumber *)rid {
    NSMutableDictionary *auth=[self.auth mutableCopy]; auth[@"repository"]=name; auth[@"repositoryID"]=rid;
    [NSUserDefaults.standardUserDefaults removeObjectForKey:autoPref];
    if (!saveSecret(sessionSlot,[NSJSONSerialization dataWithJSONObject:auth options:0 error:NULL])) {
        [self finish:@"No se pudo cambiar el destino en el llavero."]; return;
    }
    self.repository=name; self.repositoryID=rid; self.auth=auth;
    [self finish:@"Destino actualizado. Se desactivó la sincronización automática."];
}
- (void)verifyRepo:(NSString *)name identity:(NSNumber *)rid completion:(void (^)(NSNumber *))block {
    [self request:[NSString stringWithFormat:@"%@/repos/%@",api,name] method:@"GET" data:nil completion:^(id repo){
        NSDictionary *user=repo[@"owner"]; NSNumber *n=repo[@"id"];
        if (![user isKindOfClass:NSDictionary.class] || ![n isKindOfClass:NSNumber.class] || !n.unsignedLongLongValue ||
            (rid && ![n isEqual:rid]) || ![repo[@"full_name"] isEqual:name] || ![user[@"type"] isEqual:@"User"] ||
            ![self.auth[@"owner"] isEqual:user[@"id"]] || ![self.auth[@"login"] isEqual:user[@"login"]] ||
            ![repo[@"private"] isEqual:@YES] || ![repo[@"visibility"] isEqual:@"private"] || ![repo[@"fork"] isEqual:@NO] ||
            ![repo[@"archived"] isEqual:@NO] || ![repo[@"disabled"] isEqual:@NO]) {
            [self finish:@"No se verificó el repositorio. Debe ser tuyo, privado, activo y sin bifurcar."]; return;
        }
        block(n);
    }];
}
- (NSString *)repoPath { return [NSString stringWithFormat:@"%@/repos/%@/contents/%@",api,self.repository,self.fileName]; }
- (BOOL)validFile:(NSDictionary *)file {
    return [file isKindOfClass:NSDictionary.class] && [file[@"type"] isEqual:@"file"] && [file[@"path"] isEqual:self.fileName] &&
        matches(file[@"sha"],@"^[A-Fa-f0-9]{40}$") && !file[@"target"] && !file[@"submodule_git_url"];
}
- (void)readRepo {
    if (!self.repositoryID) { [self finish:@"Selecciona el repositorio de nuevo."]; return; }
    [self verifyRepo:self.repository identity:self.repositoryID completion:^(NSNumber *rid){
        [self request:self.repoPath method:@"GET" data:nil completion:^(id file){
            if (!file) { [self handle:nil key:nil sha:nil gist:nil]; return; }
            if (![self validFile:file] || ![file[@"encoding"] isEqual:@"base64"] || ![file[@"content"] isKindOfClass:NSString.class] ||
                ![file[@"size"] isKindOfClass:NSNumber.class] || [file[@"size"] unsignedIntegerValue]>1000000) {
                [self finish:@"La copia del repositorio no es válida."]; return;
            }
            NSString *raw=[[file[@"content"] stringByReplacingOccurrencesOfString:@"\n" withString:@""] stringByReplacingOccurrencesOfString:@"\r" withString:@""];
            NSData *data=[[NSData alloc] initWithBase64EncodedString:raw options:0];
            NSDictionary *doc=data.length?[SXGitCrypto open:data key:nil owner:[self.auth[@"owner"] unsignedLongLongValue] settings:self.preferences]:nil;
            if (!doc || data.length!=[file[@"size"] unsignedIntegerValue]) { [self finish:@"La copia no coincide con la cuenta o el formato de Desktop."]; return; }
            [self handle:doc key:nil sha:file[@"sha"] gist:nil];
        }];
    }];
}
- (void)writeRepo:(NSData *)data sha:(NSString *)sha {
    [self verifyRepo:self.repository identity:self.repositoryID completion:^(NSNumber *rid){
        NSMutableDictionary *body=[@{@"message":@"Sync iSonexo with Sonexo Native",@"content":[data base64EncodedStringWithOptions:0]} mutableCopy];
        if (sha) body[@"sha"]=sha;
        [self request:self.repoPath method:@"PUT" data:body completion:^(id result) {
            if (![self validFile:result[@"content"]]) { [self finish:@"No se pudo confirmar el cambio en GitHub. Revisa la copia."]; return; }
            [self finish:self.preferences?@"Preferencias guardadas en el repositorio privado.":@"Biblioteca combinada en el repositorio privado."];
        }];
    }];
}
- (void)process:(NSDictionary *)gist candidate:(NSData *)candidate {
    NSDictionary *file=gist[@"files"][self.fileName];
    NSData *key=candidate ?: secret(self.slot);
    NSDictionary *doc=nil;
    if (file) {
        if (![file isKindOfClass:NSDictionary.class] || ![file[@"truncated"] isEqual:@NO] || ![file[@"content"] isKindOfClass:NSString.class]) {
            [self finish:@"La copia está incompleta. No se ha sustituido."]; return;
        }
        NSData *data=[file[@"content"] dataUsingEncoding:NSUTF8StringEncoding];
        doc=key?[SXGitCrypto open:data key:key owner:[self.auth[@"owner"] unsignedLongLongValue] settings:self.preferences]:nil;
        if (!doc) { [self finish:@"No se pudo abrir la copia cifrada. Comprueba el código de vinculación de Desktop."]; return; }
        if (candidate && !saveSecret(self.slot,key)) { [self finish:@"No se pudo guardar la clave en el llavero."]; return; }
    } else if (candidate) {
        [self finish:@"No hay biblioteca para verificar el código."]; return;
    } else if (gist[@"files"][self.preferences?libraryName:settingsName] && self.sending) {
        NSDictionary *other=gist[@"files"][self.preferences?libraryName:settingsName];
        if (![other isKindOfClass:NSDictionary.class] || ![other[@"content"] isKindOfClass:NSString.class] || !key ||
            ![SXGitCrypto open:[other[@"content"] dataUsingEncoding:NSUTF8StringEncoding] key:key owner:[self.auth[@"owner"] unsignedLongLongValue] settings:!self.preferences]) {
            [self finish:@"No se pudo comprobar la clave de la copia existente."]; return;
        }
    }
    [self handle:doc key:key sha:nil gist:gist];
}
- (void)handle:(NSDictionary *)doc key:(NSData *)key sha:(NSString *)sha gist:(NSDictionary *)gist {
    uint64_t uid=[self.auth[@"owner"] unsignedLongLongValue];
    if (!doc && (!self.sending || self.automatic)) { [self finish:@"No hay una copia. Para crearla, guarda tus datos una vez de forma manual."]; return; }
    NSDictionary *merged=nil;
    if (self.preferences) {
        NSMutableDictionary *options=[SXCall(@"options",nil) mutableCopy];
        NSArray *players=@[@"preview",@"youtube",@"youtube_music"];
        if (!options) { [self finish:@"No se pudieron leer los ajustes locales."]; return; }
        if (!self.sending) {
            options[@"source"]=@([players indexOfObject:doc[@"player"]]);
            options[@"others"]=doc[@"different_artist"]; options[@"auto"]=doc[@"autoplay"];
            BOOL ok=[SXCall(@"setOptions",options) boolValue] && [SXCall(@"setWeights",doc[@"affinity"]) boolValue];
            [self finish:ok?@"Preferencias de Desktop aplicadas.":@"No se pudieron guardar todas las preferencias."]; return;
        }
        merged=@{@"version":@1,@"github_user_id":@(uid),@"player":players[MIN(2,[options[@"source"] unsignedIntegerValue])],
            @"autoplay":options[@"auto"]?:@YES,@"different_artist":options[@"others"]?:@NO,@"volume":doc[@"volume"]?:@70,@"affinity":SXWeights()?:@[]};
    } else {
        if (self.sending) {
            merged=[SXGitCrypto merge:doc owner:uid tracks:SXTracks() galaxies:SXGalaxies() playlists:SXPlaylists()];
            if (!merged) { [self finish:@"No hay música compatible para exportar o se superó el límite de la copia."]; return; }
        }
        if (!loadMusic(doc)) { [self finish:@"Importación parcial. Se conservó la copia de GitHub."]; return; }
        if (!self.sending) { [self finish:@"Se combinó la música de GitHub con la de este dispositivo."]; return; }
    }
    if ([doc isEqual:merged]) { [self finish:@"Tus datos están al día."]; return; }
    if (!self.repository && !key) {
        key=[SXGitCrypto newKey];
        if (!saveSecret(self.slot,key)) { [self finish:@"No se pudo guardar la clave. Se canceló el envío."]; return; }
    }
    NSData *output=[SXGitCrypto seal:merged key:key owner:uid settings:self.preferences];
    if (!output) { [self finish:@"No se pudo validar la copia para GitHub."]; return; }
    if (self.repository) { [self writeRepo:output sha:sha]; return; }
    NSString *stored=[[NSString alloc] initWithData:output encoding:NSUTF8StringEncoding];
    if (!stored || !key) { [self finish:@"No se pudo cifrar la copia."]; return; }
    if (!gist) { [self write:nil sealed:stored]; return; }
    [self read:gist[@"id"] completion:^(NSDictionary *current){
        if (![current[@"files"] isEqual:gist[@"files"]]) { [self finish:@"Otro equipo cambió la biblioteca. Vuelve a sincronizar."]; return; }
        [self write:current[@"id"] sealed:stored];
    }];
}
- (void)write:(NSString *)identifier sealed:(NSString *)text {
    NSString *url=identifier?[NSString stringWithFormat:@"%@/gists/%@",api,identifier]:[api stringByAppendingString:@"/gists"];
    NSDictionary *files=@{self.fileName:@{@"content":text}};
    NSDictionary *body=identifier?@{@"files":files}:@{@"description":gistName,@"public":@NO,@"files":files};
    [self request:url method:identifier?@"PATCH":@"POST" data:body completion:^(id g){
        if (![self own:g] || (identifier && ![identifier isEqual:g[@"id"]]) ||
            ![g[@"files"][self.fileName] isKindOfClass:NSDictionary.class] || ![text isEqual:g[@"files"][self.fileName][@"content"]]) {
            [self finish:@"No se pudo verificar la escritura. Comprueba la copia antes de intentarlo de nuevo."]; return;
        }
        [self finish:self.preferences?@"Preferencias cifradas y enviadas.":@"Biblioteca cifrada y sincronizada. Conserva tu código privado para otros dispositivos."];
    }];
}
@end

void SXShowGitHub(UIViewController *host) {
    SXGitHub *panel=SXGitHub.shared;
    if (panel.view.window || host.presentedViewController) return;
    if (!panel.auth) [panel restore];
    if (panel.parentViewController) return;
    UINavigationController *nav=[[UINavigationController alloc] initWithRootViewController:panel];
    nav.modalPresentationStyle=UIModalPresentationFormSheet;
    nav.overrideUserInterfaceStyle=UIUserInterfaceStyleDark;
    [panel render];
    [host presentViewController:nav animated:YES completion:nil];
}
void SXResumeGitHub(void) {
    SXGitHub *panel=SXGitHub.shared;
    if ([SXCall(@"options",nil)[@"offline"] boolValue] || panel.viewIfLoaded.window || panel.busy || !panel.enabled || NSDate.date.timeIntervalSince1970-panel.lastRun<120) return;
    [panel sync:YES automatic:YES candidate:nil];
}
BOOL SXGitHubSelfTest(void) {
    // Independent AES-GCM vector with key 00..0f and nonce 00..0b. No session, keychain or API calls.
    NSString *known=@"000G-40R4-0M30-E209-185G-R38E-1YZ0";
    NSData *key=[SXGitCrypto keyForCode:known];
    if (!key || ![known isEqual:[SXGitCrypto codeForKey:key]]) return NO;
    NSString *vector=@"{\"sonexo\":\"sonexo-sealed-v1\",\"key\":\"be45cb26\",\"nonce\":\"AAECAwQFBgcICQoL\",\"data\":\"6E7RqxRonjsl8Fu7GoEXYcdOb4QMmI6TlH6YSTZ+k1mphq+FlePckGLOUrrsq7jgrvZg0j7ca1cMLx6w3yFlxqBVqGJ9PKZ/WlwYLAhJKmEz8alJbv3xo46UoqSec9FVHVymYIzPuTwL+O1Gb/0Y2YQ=\"}";
    NSData *data=[vector dataUsingEncoding:NSUTF8StringEncoding];
    NSDictionary *empty=[SXGitCrypto open:data key:key owner:15 settings:NO];
    if (!empty || [SXGitCrypto open:data key:key owner:16 settings:NO] || [SXGitCrypto open:data key:[SXGitCrypto newKey] owner:15 settings:NO]) return NO;
    NSDictionary *song=@{@"id":@"x",@"title":@"Prueba",@"artist":@"Sonexo",@"album":@"Demo",@"saved":@YES};
    NSDictionary *music=[SXGitCrypto merge:empty owner:15 tracks:@[song] galaxies:@[] playlists:@[@{@"title":@"Ejemplo",@"tracks":@[song]}]];
    if ([music[@"tracks"] count]!=1 || [music[@"playlists"] count]!=1 || [music[@"orbit"] count]!=1) return NO;
    NSDictionary *prefs=@{@"version":@1,@"github_user_id":@15,@"player":@"preview",@"autoplay":@YES,@"different_artist":@NO,@"volume":@70,@"affinity":@[@10,@20,@30,@40,@50,@60,@70,@80]};
    NSData *settings=[SXGitCrypto seal:prefs key:key owner:15 settings:YES];
    if (!settings || ![prefs isEqual:[SXGitCrypto open:settings key:key owner:15 settings:YES]] || [SXGitCrypto open:settings key:key owner:15 settings:NO]) return NO;
    NSData *sealed=[SXGitCrypto seal:music key:key owner:15 settings:NO];
    return sealed && [music isEqual:[SXGitCrypto open:sealed key:key owner:15 settings:NO]];
}
