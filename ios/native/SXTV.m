// Sonexo TV v1, map mode. Only active, explicitly approved sessions transmit.
// Match desktop/src/tv.rs, desktop/src/tv/wire.rs and server/tv-signal.js.
#import "SXBridge.h"
#import <CommonCrypto/CommonKeyDerivation.h>
#import <math.h>

@interface SXTVCrypto : NSObject
+ (NSString *)address:(NSData *)seed label:(NSString *)label;
+ (NSString *)seal:(NSString *)text address:(NSString *)key seed:(NSData *)seed;
+ (NSString *)openPacket:(NSString *)text address:(NSString *)key seed:(NSData *)seed;
@end

static BOOL TVMatch(id value, NSString *pattern) {
    return [value isKindOfClass:NSString.class] && [value length] &&
           [value rangeOfString:pattern options:NSRegularExpressionSearch].length==[value length];
}
static NSString *TVPin(NSString *s) {
    if (!s.length || s.length>64) return nil;
    NSMutableCharacterSet *skip=NSCharacterSet.whitespaceAndNewlineCharacterSet.mutableCopy;
    [skip addCharactersInString:@"-"];
    NSString *p=[[s componentsSeparatedByCharactersInSet:skip] componentsJoinedByString:@""];
    return TVMatch(p,@"^[0-9]{10}$") ? p : nil;
}
static NSMutableData *TVSeed(NSString *pin) {
    if (!TVMatch(pin,@"^[0-9]{10}$")) return nil;
    static const uint8_t salt[]="sonexo/tv/v1";
    NSMutableData *seed=[NSMutableData dataWithLength:32];
    int code=CCKeyDerivationPBKDF(kCCPBKDF2,pin.UTF8String,10,salt,sizeof(salt)-1,kCCPRFHmacAlgSHA256,
                                 250000,seed.mutableBytes,seed.length);
    return code==0 ? seed : nil;
}
static NSString *TVJSON(id value) {
    NSData *raw=[NSJSONSerialization dataWithJSONObject:value options:NSJSONWritingWithoutEscapingSlashes error:NULL];
    return raw ? [[NSString alloc] initWithData:raw encoding:NSUTF8StringEncoding] : nil;
}
static NSString *TVText(id raw, NSUInteger max) {
    if (![raw isKindOfClass:NSString.class] || [raw length]>max ||
        [raw rangeOfCharacterFromSet:NSCharacterSet.controlCharacterSet].location!=NSNotFound) return @"";
    // A provider's malformed title must not forward local paths, links or credentials.
    NSString *s=raw;
    if ([s rangeOfString:@"(?i)(://|\\\\|@|(^|\\s)(?:[.~]*/|file:|data:|token=|access_token=|github_pat_|gh[pours]_))"
                  options:NSRegularExpressionSearch].location!=NSNotFound) return @"";
    return [s stringByTrimmingCharactersInSet:NSCharacterSet.whitespaceAndNewlineCharacterSet];
}
static NSArray *TVEntry(NSDictionary *t) {
    if (![t isKindOfClass:NSDictionary.class] || [t[@"local"] boolValue] || [t[@"id"] hasPrefix:@"file:"]) return nil;
    NSString *title=TVText(t[@"title"],200), *artist=TVText(t[@"artist"],160);
    if (!title.length || !artist.length) return nil;
    NSString *albumID=t[@"albumKey"] ?: [t[@"album_id"] description];
    if (TVMatch(albumID,@"^[0-9]{1,15}$") && [t[@"id"] hasPrefix:[albumID stringByAppendingString:@":"]])
        return @[albumID,title];
    NSString *art=@"", *url=t[@"cover"];
    if ([url isKindOfClass:NSString.class] && [url hasPrefix:@"https://"] && url.length<=328 &&
        ![url containsString:@".."] && TVMatch(url,@"^https://is[0-9]+[a-z-]*\\.mzstatic\\.com/image/thumb/[A-Za-z0-9./%_-]+$"))
        art=[url substringFromIndex:8];
    NSMutableArray *genres=[NSMutableArray array];
    if ([t[@"genres"] isKindOfClass:NSArray.class]) for (id tag in t[@"genres"]) {
        NSString *safe=TVText(tag,60); if (safe.length) [genres addObject:safe];
        if (genres.count==4) break;
    }
    NSUInteger year=[t[@"year"] unsignedIntegerValue];
    return @[@"tv",title,artist,TVText(t[@"album"],180),@(year<=2200?year:0),art,@0,genres];
}
static NSString *TVState(NSDictionary *track, NSArray *neighbors, NSDictionary *options) {
    NSString *standby=@"{\"state\":null}";
    NSArray *root=TVEntry(track);
    if (!root) return standby;
    NSMutableArray *rows=[NSMutableArray array];
    for (NSDictionary *dto in neighbors) {
        NSArray *entry=TVEntry(dto); if (!entry) continue;
        double score=[dto[@"score"] doubleValue];
        double weight=isfinite(score) ? round(fmin(100,fmax(0,score))*2400)/10000 : 0;
        [rows addObject:@[entry,@(weight),@NO,@(weight>0),@(weight>0)]];
        if (rows.count==8) break;
    }
    double duration=[track[@"duration"] doubleValue], position=[track[@"position"] doubleValue];
    double fraction=duration>0 && isfinite(position) ? fmin(1,fmax(0,position/duration)) : 0;
    NSDictionary *music=@{@"song":root,@"fraction":@(fraction),@"playing":@([track[@"playing"] boolValue]),
                          @"loop":@([options[@"repeat"] boolValue])};
    NSString *frame=TVJSON(@{@"state":@{
        @"map":@{@"kind":@"map",@"root":root,@"rows":rows},
        @"theme":[options[@"theme"] integerValue]==1?@"classic":@"neon",
        @"covers":[options[@"shape"] integerValue]==0?@"round":@"original",
        @"camera":@[@0,@0,@0,@0],@"music":music}});
    return frame && [frame lengthOfBytesUsingEncoding:NSUTF8StringEncoding]<=24000 ? frame : standby;
}
static uint64_t TVHeartbeat(NSString *payload) {
    if (!payload.length || payload.length>256) return 0;
    id value=[NSJSONSerialization JSONObjectWithData:[payload dataUsingEncoding:NSUTF8StringEncoding] options:0 error:NULL];
    if (![value isKindOfClass:NSArray.class] || [value count]!=2 || ![value[1] isEqual:@"ready"]) return 0;
    NSNumber *n=value[0];
    if (![n isKindOfClass:NSNumber.class] || CFGetTypeID((__bridge CFTypeRef)n)==CFBooleanGetTypeID() ||
        n.doubleValue<1 || n.doubleValue>9007199254740991. || n.doubleValue!=n.unsignedLongLongValue) return 0;
    return n.unsignedLongLongValue;
}

// Requests have no cookies, persisted credentials or redirects. Keys are
// derived mailbox names only. No PIN, AES key, SDP or provider URL is posted.
typedef void (^TVReply)(NSInteger status,NSString *packet);
@interface SXTVPost : NSObject <NSURLSessionDataDelegate>
@property(nonatomic,strong) NSMutableData *bytes;
@property(nonatomic,copy) TVReply completion;
@property(nonatomic) BOOL reading;
@end
@implementation SXTVPost
- (void)URLSession:(NSURLSession *)s task:(NSURLSessionTask *)t willPerformHTTPRedirection:(NSHTTPURLResponse *)r
        newRequest:(NSURLRequest *)q completionHandler:(void (^)(NSURLRequest *))done { done(nil); }
- (void)URLSession:(NSURLSession *)s dataTask:(NSURLSessionDataTask *)task didReceiveData:(NSData *)data {
    if (self.bytes.length + data.length>48512) { self.bytes=nil; [task cancel]; }
    else [self.bytes appendData:data];
}
- (void)URLSession:(NSURLSession *)s task:(NSURLSessionTask *)task didCompleteWithError:(NSError *)error {
    NSInteger code=error ? 0 : ((NSHTTPURLResponse *)task.response).statusCode;
    NSString *packet=nil;
    if (self.reading && code==200) {
        id result=[NSJSONSerialization JSONObjectWithData:self.bytes options:0 error:NULL];
        id value=[result isKindOfClass:NSDictionary.class] ? result[@"data"] : nil;
        if ([value isKindOfClass:NSString.class]) packet=value;
        else if (value!=NSNull.null) code=400;
    }
    TVReply callback=self.completion; self.completion=nil;
    [s finishTasksAndInvalidate];
    if (callback) callback(code,packet);
}
@end
static NSURLSessionDataTask *TVPost(NSString *action,NSString *key,NSString *data,TVReply response) {
    NSMutableDictionary *body=[@{@"action":action,@"key":key} mutableCopy];
    if (data) body[@"data"]=data;
    NSMutableURLRequest *q=[NSMutableURLRequest requestWithURL:[NSURL URLWithString:@"https://www.sonexo.app/api/galaxy?tv=1"]];
    q.HTTPMethod=@"POST";
    q.HTTPBody=[NSJSONSerialization dataWithJSONObject:body options:0 error:NULL];
    [q setValue:@"https://www.sonexo.app" forHTTPHeaderField:@"Origin"];
    [q setValue:@"application/json" forHTTPHeaderField:@"Content-Type"];
    [q setValue:@"no-store" forHTTPHeaderField:@"Cache-Control"];
    NSURLSessionConfiguration *config=NSURLSessionConfiguration.ephemeralSessionConfiguration;
    config.URLCache=nil; config.HTTPCookieStorage=nil; config.URLCredentialStorage=nil;
    config.timeoutIntervalForResource=5; config.timeoutIntervalForRequest=5;
    SXTVPost *delegate=[SXTVPost new]; delegate.completion=response; delegate.bytes=[NSMutableData data];
    delegate.reading=[action isEqual:@"read"] || [action isEqual:@"poll"];
    NSURLSession *session=[NSURLSession sessionWithConfiguration:config delegate:delegate delegateQueue:NSOperationQueue.mainQueue];
    NSURLSessionDataTask *task=[session dataTaskWithRequest:q]; [task resume]; return task;
}

static NSString *TVError(NSInteger status) {
    if (status==409) return @"Código en uso. Solicita otro en el televisor.";
    if (status==429) return @"Demasiados intentos. Espera un minuto.";
    if (status==400) return @"Mensaje no válido. Solicita otro código.";
    return @"No se pudo conectar con Sonexo. Comprueba tu conexión.";
}
static double TVNow(void) { return NSProcessInfo.processInfo.systemUptime; }
@interface SXTVRelay : NSObject
@property(nonatomic,strong) NSMutableData *seed;
@property(nonatomic,copy) NSString *pending;
@property(nonatomic,copy) NSString *outbox;
@property(nonatomic,copy) NSString *inbox;
@property(nonatomic,copy) void (^notice)(NSString *text,BOOL active);
@property(nonatomic) BOOL active,connected,polling,writing;
@property(nonatomic) uint64_t sent,seen;
@property(nonatomic) double started,heartbeat,lastPoll,lastSend;
@property(nonatomic,strong) NSTimer *timer;
- (void)tick;
@end
@implementation SXTVRelay
- (void)removeAnswer {
    if (self.pending) TVPost(@"remove",self.pending,nil,nil);
    self.pending=nil;
}
- (void)stop:(NSString *)why {
    if (!self.active) return;
    self.active=NO;
    [self.timer invalidate]; self.timer=nil;
    [self.seed resetBytesInRange:NSMakeRange(0,self.seed.length)]; self.seed=nil;
    if (self.outbox) TVPost(@"clear",self.outbox,nil,nil);
    [self removeAnswer];
    if (self.notice) self.notice(why,NO);
    self.notice=nil;
}
- (void)write:(NSString *)text initial:(BOOL)initial {
    if (!self.active || self.writing) return;
    self.sent+=1;
    NSString *envelope=TVJSON(@[@(self.sent),text]);
    NSString *packet=envelope ? [SXTVCrypto seal:envelope address:self.outbox seed:self.seed] : nil;
    if (packet.length<40 || packet.length>48000) { [self stop:TVError(400)]; return; }
    self.writing=YES;
    self.lastSend=TVNow();
    TVPost(@"frame",self.outbox,packet,^(NSInteger code,NSString *unused){
        self.writing=NO;
        // If Stop raced a request that was already on the wire, clear it again.
        if (!self.active) { TVPost(@"clear",self.outbox,nil,nil); return; }
        if (code!=200 && (initial || (code>0 && code<500))) { [self stop:TVError(code)]; return; }
        if (initial) {
            self.started=TVNow();
            __weak typeof(self) weakSelf=self;
            self.timer=[NSTimer timerWithTimeInterval:.25 repeats:YES block:^(NSTimer *t){ [weakSelf tick]; }];
            [NSRunLoop.mainRunLoop addTimer:self.timer forMode:NSRunLoopCommonModes];
            [self tick];
        } else if (self.notice) {
            if (code!=200) self.notice(@"Conexión interrumpida. Intentando de nuevo…",YES);
            else if ([text isEqual:@"{\"state\":null}"]) self.notice(@"TV en espera. La pista actual se mantiene privada.",YES);
            else self.notice(@"TV vinculada · Mapa cifrado, sin audio",YES);
        }
    });
}
- (void)poll {
    self.polling=YES; self.lastPoll=TVNow();
    TVPost(@"poll",self.inbox,nil,^(NSInteger code,NSString *packet){
        self.polling=NO;
        if (!self.active) return;
        if (code!=200) {
            if (!self.connected || (code>0 && code<500)) [self stop:TVError(code)];
            return;
        }
        if (!packet) {
            if (self.connected) [self stop:@"El televisor se desconectó."];
            return;
        }
        NSString *message=[SXTVCrypto openPacket:packet address:self.inbox seed:self.seed];
        uint64_t n=TVHeartbeat(message);
        if (!n) { [self stop:TVError(400)]; return; }
        if (n<=self.seen) return; // A cached packet never extends the session.
        self.seen=n;
        self.heartbeat=TVNow();
        if (!self.connected) {
            [self removeAnswer];
            self.connected=YES; self.lastSend=0;
            if (self.notice) self.notice(@"TV vinculada. Preparando el mapa…",YES);
            [self tick];
        }
    });
}
- (void)tick {
    if (!self.active) return;
    if (UIApplication.sharedApplication.applicationState!=UIApplicationStateActive) {
        [self stop:@"Envío detenido al salir de iSonexo."]; return;
    }
    double now=TVNow();
    if (!self.connected && now-self.started>18.) { [self stop:@"El código venció o la TV no respondió."]; return; }
    if (self.connected && now-self.heartbeat>25.) { [self stop:@"Se perdió la conexión con el televisor."]; return; }
    if (!self.polling && now-self.lastPoll>=(self.connected?4.:.9)) [self poll];
    if (!self.connected || self.writing || now-self.lastSend<2.8) return;
    NSDictionary *options=SXCall(@"options",nil);
    if (!options || [options[@"offline"] boolValue]) { [self stop:@"Envío detenido en modo local."]; return; }
    NSDictionary *track=SXTrack();
    [self write:TVState(track,TVEntry(track)?SXNeighbors():@[],options) initial:NO];
}
- (void)readOffer:(BOOL)retry {
    if (!self.active) return;
    NSString *key=[SXTVCrypto address:self.seed label:@"offer"];
    TVPost(@"read",key,nil,^(NSInteger status,NSString *offer){
        if (!self.active) return;
        if (status!=200) { [self stop:TVError(status)]; return; }
        if (!offer) {
            if (retry) dispatch_after(dispatch_time(DISPATCH_TIME_NOW,1200*NSEC_PER_MSEC),dispatch_get_main_queue(),^{ [self readOffer:NO]; });
            else [self stop:@"Código incorrecto o vencido. Comprueba los diez dígitos."];
            return;
        }
        // Authenticate the offer. The receiver's SDP is not used, stored or logged.
        if (offer.length>20000 || ![SXTVCrypto openPacket:offer address:key seed:self.seed]) {
            [self stop:TVError(400)]; return;
        }
        NSString *mailbox=[SXTVCrypto address:self.seed label:[@"answer:" stringByAppendingString:offer]];
        NSString *reply=[SXTVCrypto seal:@"map" address:mailbox seed:self.seed];
        if (!reply) { [self stop:TVError(400)]; return; }
        NSString *nonce=[NSString stringWithFormat:@"%@:%@",offer,reply];
        TVPost(@"put",mailbox,reply,^(NSInteger code, NSString *unused){
            if (code!=200) { [self stop:TVError(code)]; return; }
            // Only delete an answer we successfully acquired. A 409 belongs to a different sender.
            self.pending=mailbox;
            if (!self.active) { [self removeAnswer]; return; }
            self.outbox=[SXTVCrypto address:self.seed label:[@"remote:" stringByAppendingString:nonce]];
            self.inbox=[SXTVCrypto address:self.seed label:[@"screen:" stringByAppendingString:nonce]];
            [self write:@"ready" initial:YES];
        });
    });
}
- (void)begin:(NSString *)code {
    self.active=YES;
    dispatch_async(dispatch_get_global_queue(QOS_CLASS_USER_INITIATED,0), ^{
        NSMutableData *derived=TVSeed(code);
        dispatch_async(dispatch_get_main_queue(), ^{
            if (!self.active) { [derived resetBytesInRange:NSMakeRange(0,derived.length)]; return; }
            if (!derived) { [self stop:TVError(400)]; return; }
            self.seed=derived;
            [self readOffer:YES];
        });
    });
}
@end

@interface SXTVSheet : UITableViewController
@property(nonatomic,strong) SXTVRelay *session;
@property(nonatomic,strong) UITextField *pin;
@property(nonatomic,copy) NSString *message;
@property(nonatomic,copy) NSArray<NSDictionary *> *neighbors;
@property(nonatomic,copy) NSString *focus;
@end
@implementation SXTVSheet
- (void)viewDidLoad {
    [super viewDidLoad];
    self.title=@"Sonexo TV";
    self.tableView.backgroundColor=[UIColor colorWithRed:.036 green:.05 blue:.11 alpha:1];
    self.tableView.keyboardDismissMode=UIScrollViewKeyboardDismissModeOnDrag;
    self.tableView.rowHeight=UITableViewAutomaticDimension;
    self.navigationItem.rightBarButtonItem=[[UIBarButtonItem alloc] initWithBarButtonSystemItem:UIBarButtonSystemItemDone
                                                                                      target:self action:@selector(done)];
    self.pin=[UITextField new];
    self.pin.placeholder=@"Código de 10 dígitos";
    self.pin.font=[UIFont monospacedDigitSystemFontOfSize:20 weight:UIFontWeightMedium];
    self.pin.accessibilityLabel=@"Código que aparece en Sonexo TV";
    self.pin.textAlignment=NSTextAlignmentCenter;
    self.pin.secureTextEntry=YES;
    self.pin.keyboardType=UIKeyboardTypeNumberPad;
    self.pin.autocorrectionType=UITextAutocorrectionTypeNo;
    self.message=@"Introduce el código que aparece en tu televisor.";
    [NSNotificationCenter.defaultCenter addObserver:self selector:@selector(inactive:)
        name:UIApplicationWillResignActiveNotification object:nil];
}
- (void)inactive:(NSNotification *)note {
    self.pin.text=@"";
    [self.session stop:@"Envío detenido al salir de iSonexo."];
}
- (void)done {
    [self.session stop:@"Envío detenido."];
    [self dismissViewControllerAnimated:YES completion:nil];
}
- (void)viewDidDisappear:(BOOL)animated {
    [super viewDidDisappear:animated];
    if (self.navigationController.isBeingDismissed || !self.view.window) [self.session stop:@"Envío detenido."];
}
- (void)dealloc {
    [NSNotificationCenter.defaultCenter removeObserver:self];
    _session.notice=nil;
    [_session stop:@"Envío detenido."];
}
- (void)showStatus:(NSString *)text {
    self.message=text;
    self.pin.enabled=!self.session.active;
    NSDictionary *track=SXTrack();
    self.focus=TVEntry(track) ? track[@"title"] : @"Mapa privado";
    if (self.session.connected && self.session.active && TVEntry(track)) {
        NSMutableArray *visible=[NSMutableArray array];
        for (NSDictionary *dto in SXNeighbors()) if (TVEntry(dto)) [visible addObject:dto];
        self.neighbors=visible;
    } else self.neighbors=@[];
    [self.tableView reloadData];
}
- (void)authorize {
    [self.pin resignFirstResponder];
    NSString *code=TVPin(self.pin.text);
    if (!code) { [self showStatus:@"Usa exactamente los diez dígitos del televisor."]; return; }
    if ([SXCall(@"options",nil)[@"offline"] boolValue]) { [self showStatus:@"Activa las consultas en línea en Reproducción."]; return; }
    if (!TVEntry(SXTrack())) { [self showStatus:@"Elige una canción de catálogo. Los archivos locales permanecen privados."]; return; }
    UIAlertController *ask=[UIAlertController alertControllerWithTitle:@"¿Compartir con esta TV?"
        message:@"La TV verá la canción del catálogo, sus conexiones y el progreso de reproducción. Sonexo transporta el mapa cifrado. No se envían audio, archivos locales, credenciales ni historial. Al cerrar esta ventana se detendrá el envío."
        preferredStyle:UIAlertControllerStyleAlert];
    [ask addAction:[UIAlertAction actionWithTitle:@"Cancelar" style:UIAlertActionStyleCancel handler:nil]];
    [ask addAction:[UIAlertAction actionWithTitle:@"Autorizar y enviar" style:UIAlertActionStyleDefault handler:^(UIAlertAction *action) {
        if (self.session.active || ![TVPin(self.pin.text) isEqual:code] ||
            UIApplication.sharedApplication.applicationState!=UIApplicationStateActive) return;
        self.pin.text=@"";
        self.session=[SXTVRelay new];
        __weak typeof(self) weakSelf=self;
        self.session.notice=^(NSString *text, BOOL active){ [weakSelf showStatus:text]; };
        [self.session begin:code];
        [self showStatus:@"Vinculando con el televisor…"];
    }]];
    [self presentViewController:ask animated:YES completion:nil];
}
- (NSInteger)numberOfSectionsInTableView:(UITableView *)table {return self.neighbors.count?2:1;}
- (NSInteger)tableView:(UITableView *)table numberOfRowsInSection:(NSInteger)section {
    return section ? self.neighbors.count : 2;
}
- (NSString *)tableView:(UITableView *)table titleForHeaderInSection:(NSInteger)section {
    if (section) return @"Selecciona una conexión para cambiar el mapa";
    return self.session.active ? @"Transmisión" : @"Abre sonexo.app/tv en el televisor";
}
- (NSString *)tableView:(UITableView *)table titleForFooterInSection:(NSInteger)section {
    if (section) return nil;
    NSString *note=self.session.active ? @"Cierra esta ventana para detener la transmisión." :
        @"Elige únicamente un televisor de confianza. El audio se queda en tu dispositivo.";
    return [NSString stringWithFormat:@"%@\n\n%@",self.message,note];
}
- (UITableViewCell *)tableView:(UITableView *)table cellForRowAtIndexPath:(NSIndexPath *)index {
    UITableViewCell *cell=[[UITableViewCell alloc] initWithStyle:UITableViewCellStyleSubtitle reuseIdentifier:nil];
    cell.backgroundColor=[UIColor colorWithRed:.078 green:.096 blue:.17 alpha:1];
    cell.textLabel.numberOfLines=2;
    cell.textLabel.font=[UIFont preferredFontForTextStyle:UIFontTextStyleHeadline];
    cell.detailTextLabel.textColor=UIColor.secondaryLabelColor;
    if (index.section) {
        NSDictionary *song=self.neighbors[index.row];
        cell.textLabel.text=song[@"title"]; cell.detailTextLabel.text=song[@"artist"];
        cell.imageView.image=[UIImage systemImageNamed:@"music.note"];
    } else if (!index.row) {
        cell.selectionStyle=UITableViewCellSelectionStyleNone;
        if (self.session.active) {
            cell.imageView.image=[UIImage systemImageNamed:@"tv"];
            cell.textLabel.text=self.focus;
            cell.detailTextLabel.text=self.session.connected?@"Solo mapa":@"Esperando confirmación";
        } else {
            [cell.contentView addSubview:self.pin];
            self.pin.translatesAutoresizingMaskIntoConstraints=NO;
            [NSLayoutConstraint activateConstraints:@[
                [self.pin.topAnchor constraintEqualToAnchor:cell.contentView.topAnchor constant:6],
                [self.pin.bottomAnchor constraintEqualToAnchor:cell.contentView.bottomAnchor constant:-6],
                [self.pin.leadingAnchor constraintEqualToAnchor:cell.contentView.leadingAnchor constant:12],
                [self.pin.trailingAnchor constraintEqualToAnchor:cell.contentView.trailingAnchor constant:-12],
                [self.pin.heightAnchor constraintGreaterThanOrEqualToConstant:44]
            ]];
        }
    } else {
        cell.textLabel.text=self.session.active?@"Detener envío":@"Vincular televisor";
        cell.textLabel.textColor=self.session.active?UIColor.systemRedColor:self.view.tintColor;
        cell.imageView.image=[UIImage systemImageNamed:self.session.active?@"stop.circle.fill":@"tv"];
        cell.imageView.tintColor=cell.textLabel.textColor;
    }
    return cell;
}
- (void)tableView:(UITableView *)table didSelectRowAtIndexPath:(NSIndexPath *)index {
    [table deselectRowAtIndexPath:index animated:YES];
    if (index.section) {
        if (self.session.active && self.session.connected && index.row<(NSInteger)self.neighbors.count) {
            SXSelect(self.neighbors[index.row][@"id"]);
            [self showStatus:@"Actualizando el mapa…"];
        }
    } else if (index.row) {
        if (self.session.active) [self.session stop:@"Envío detenido."];
        else [self authorize];
    } else if (!self.session.active) [self.pin becomeFirstResponder];
}
@end
void SXShowTV(UIViewController *host) {
    if (!NSThread.isMainThread) { dispatch_async(dispatch_get_main_queue(),^{ SXShowTV(host); }); return; }
    if (!host || host.presentedViewController) return;
    SXTVSheet *vc=[[SXTVSheet alloc] initWithStyle:UITableViewStyleInsetGrouped];
    UINavigationController *nav=[[UINavigationController alloc] initWithRootViewController:vc];
    nav.modalPresentationStyle=UIModalPresentationFormSheet;
    nav.overrideUserInterfaceStyle=UIUserInterfaceStyleDark;
    nav.view.tintColor=[UIColor colorWithRed:.36 green:.9 blue:.84 alpha:1];
    [host presentViewController:nav animated:YES completion:nil];
}

// Pure interoperability probe: WebCrypto's published desktop fixture, a
// fresh roundtrip, replay-counter validation and the public metadata boundary.
// The simulated check never opens a mailbox, publishes a frame or reads a user PIN.
BOOL SXTVSelfTest(void) {
    if (TVPin(@"012345678a") || TVPin(@"01234567890") || ![TVPin(@"01234 56-789") isEqual:@"0123456789"]) return NO;
    NSMutableData *seed=TVSeed(@"0123456789");
    if (!seed) return NO;
    NSString *key=[SXTVCrypto address:seed label:@"offer"];
    if (![key isEqual:@"6f4ef30091d60da3ad16e762f1baa56af42ceddced93a2071b9af8b1e51bf46a"]) return NO;
    NSString *fixture=@"AAECAwQFBgcICQoLd-o2VHzbxZP24dwZ3HM_74lC0g";
    if (![[SXTVCrypto openPacket:fixture address:key seed:seed] isEqual:@"map"] ||
        [SXTVCrypto openPacket:fixture address:@"wrong-mailbox" seed:seed]) return NO;
    NSString *answer=[SXTVCrypto seal:@"[1,\"ready\"]" address:key seed:seed];
    if (!answer || TVHeartbeat([SXTVCrypto openPacket:answer address:key seed:seed])!=1 ||
        TVHeartbeat(@"[true,\"ready\"]") || TVHeartbeat(@"[4,\"unknown\"]")) return NO;
    NSDictionary *test=@{@"title":@"Song",@"artist":@"Band",@"id":@"private-id",@"score":@99,
        @"cover":@"https://other.invalid/private.jpg",@"preview":@"private-url",@"spotify":@"private-provider",
        @"position":@20,@"duration":@40,@"plays":@1234567,@"saved":@YES};
    NSDictionary *local=@{@"local":@YES,@"title":@"private-audio",@"artist":@"Artist"};
    if (TVEntry(local) || ![TVState(local,@[test],@{}) isEqual:@"{\"state\":null}"]) return NO;
    NSMutableArray *rows=[NSMutableArray arrayWithObject:local];
    for (int i=0; i<10; ++i) [rows addObject:test];
    NSString *frame=TVState(test,rows,@{});
    if ([frame containsString:@"private"] || [frame containsString:@"1234567"]) return NO;
    NSDictionary *json=[NSJSONSerialization JSONObjectWithData:[frame dataUsingEncoding:NSUTF8StringEncoding] options:0 error:NULL];
    id state=json[@"state"];
    return [state isKindOfClass:NSDictionary.class] && [state[@"map"][@"rows"] count]==8 &&
        [state[@"map"][@"root"][0] isEqual:@"tv"] && [state[@"music"][@"fraction"] doubleValue]==.5;
}
