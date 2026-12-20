// UIKit navigation stays independent of the orbit's display link and AVPlayer.
#import "SXBridge.h"
static UIColor *mint(void){return [UIColor colorWithRed:.32 green:.89 blue:.84 alpha:1];}
static UIColor *night(void){return [UIColor colorWithRed:.035 green:.050 blue:.11 alpha:1];}
static UIColor *panel(void){return [UIColor colorWithRed:.082 green:.098 blue:.176 alpha:1];}
static void route(UIViewController *host, NSInteger key);
static void pref(NSString *key, NSNumber *value){
    NSMutableDictionary *o=[SXCall(@"options",nil) mutableCopy];
    o[key]=value; SXCall(@"setOptions",o);
}
static void alert(UIViewController *vc, NSString *title, NSString *body) {
    UIAlertController *p=[UIAlertController alertControllerWithTitle:title message:body preferredStyle:UIAlertControllerStyleAlert];
    [p addAction:[UIAlertAction actionWithTitle:@"Aceptar" style:UIAlertActionStyleDefault handler:nil]];
    [vc presentViewController:p animated:YES completion:nil];
}
static UINavigationController *sheet(UIViewController *host, UIViewController *root){
    UINavigationController *nav=[[UINavigationController alloc]initWithRootViewController:root];
    nav.modalPresentationStyle=UIModalPresentationFormSheet;
    nav.preferredContentSize=CGSizeMake(570,760);
    nav.view.tintColor=mint();nav.overrideUserInterfaceStyle=UIUserInterfaceStyleDark;
    nav.sheetPresentationController.detents=@[UISheetPresentationControllerDetent.largeDetent];
    nav.sheetPresentationController.prefersGrabberVisible=YES;
    [host presentViewController:nav animated:YES completion:nil];return nav;
}
@interface SXSettings : UITableViewController
@property(nonatomic,strong) NSMutableDictionary *options;
@property(nonatomic,strong) NSMutableArray *weights;
@property(nonatomic,strong) NSArray *neighbors;
@end
@implementation SXSettings
- (void)viewDidLoad {
    [super viewDidLoad];self.title=@"Conexiones";
    self.tableView.backgroundColor=night();
    self.options=[SXCall(@"options",nil) mutableCopy]; self.weights=SXWeights().mutableCopy;
    self.neighbors=SXNeighbors();
    self.navigationItem.leftBarButtonItem=[[UIBarButtonItem alloc]initWithBarButtonSystemItem:UIBarButtonSystemItemCancel target:self action:@selector(close)];
    self.navigationItem.rightBarButtonItem=[[UIBarButtonItem alloc]initWithTitle:@"Aplicar" style:UIBarButtonItemStyleDone target:self action:@selector(apply)];
}
- (void)close{[self dismissViewControllerAnimated:YES completion:nil];}
- (void)apply{
    if([[_weights valueForKeyPath:@"@sum.self"] integerValue]==0){alert(self,@"Ajusta la afinidad",@"Elige al menos un criterio con peso mayor que cero.");return;}
    if(![SXCall(@"setOptions",_options) boolValue] || ![SXCall(@"setWeights",_weights) boolValue]){
        alert(self,@"No se guardaron los cambios",@"Comprueba el espacio libre del dispositivo.");return;
    }
    [self close];
}
- (NSInteger)numberOfSectionsInTableView:(UITableView *)tv{return 4;}
- (NSInteger)tableView:(UITableView *)tv numberOfRowsInSection:(NSInteger)s{return s==0 ? 8 : s==1 ? 3 : s==2 ? 2 : _neighbors.count;}
- (NSString *)tableView:(UITableView *)tv titleForHeaderInSection:(NSInteger)s{
    return @[@"Pesos de afinidad",@"Aspecto del mapa",@"Exploración",@"Por qué están conectadas · mapa actual"][s];
}
- (void)adjust:(UISlider *)s{
    _weights[s.tag]=@(lround(s.value));s.accessibilityValue=[_weights[s.tag] stringValue];
    UITableViewCell *cell=[self.tableView cellForRowAtIndexPath:[NSIndexPath indexPathForRow:s.tag inSection:0]];
    cell.detailTextLabel.text=s.accessibilityValue;
}
- (NSString *)key:(NSIndexPath *)ip{
    return ip.section==1 ? @[@"theme",@"shape",@"still"][ip.row] : @[@"language",@"others"][ip.row];
}
- (NSArray *)choices:(NSString *)key{
    return @{@"theme":@[@"Noche",@"Negro OLED",@"Amatista",@"Laguna"],
             @"shape":@[@"Círculo",@"Redondeada",@"Cuadrada"],
             @"language":@[@"Todos",@"Mismo idioma",@"Español",@"Inglés",@"Español e inglés"]}[key];
}
- (void)toggle:(UISwitch *)sw { _options[sw.accessibilityIdentifier]=@(sw.on); }
- (UITableViewCell *)tableView:(UITableView *)tv cellForRowAtIndexPath:(NSIndexPath *)ip{
    UITableViewCell *c=[[UITableViewCell alloc]initWithStyle:UITableViewCellStyleSubtitle reuseIdentifier:nil];
    c.backgroundColor=panel();c.textLabel.numberOfLines=2;c.detailTextLabel.numberOfLines=3;
    c.textLabel.font=[UIFont preferredFontForTextStyle:UIFontTextStyleSubheadline];c.detailTextLabel.textColor=mint();
    if(ip.section==0){
        NSString *label=@[@"Estilo e instrumentos",@"Género",@"Ritmo y tempo",@"Letra",@"Época",@"Secuencia de acordes",@"Progresión armónica",@"Estructura"][ip.row];
        c.textLabel.text=label;c.detailTextLabel.text=[_weights[ip.row] stringValue];
        UISlider *s=[[UISlider alloc]initWithFrame:CGRectMake(0,0,MIN(200,MAX(100,tv.bounds.size.width*.37)),44)];
        s.minimumValue=0;s.maximumValue=100;s.value=[_weights[ip.row] floatValue];s.tag=ip.row;
        s.accessibilityLabel=label;s.accessibilityValue=c.detailTextLabel.text;
        [s addTarget:self action:@selector(adjust:) forControlEvents:UIControlEventValueChanged];
        c.accessoryView=s;c.selectionStyle=UITableViewCellSelectionStyleNone;
    }else if(ip.section==3){
        NSDictionary *track=_neighbors[ip.row];
        c.textLabel.text=[NSString stringWithFormat:@"%@ · %.0f%%",track[@"title"],[track[@"score"] doubleValue]];
        NSMutableArray *reasons=[NSMutableArray new];
        [track[@"values"] enumerateObjectsUsingBlock:^(id x,NSUInteger i,BOOL *stop){
            if([x isKindOfClass:NSNumber.class] && [x doubleValue]>0 && i<8)
                [reasons addObject:[NSString stringWithFormat:@"%@ %.0f",@[@"Estilo",@"Género",@"Ritmo",@"Letra",@"Época",@"Acordes",@"Armonía",@"Estructura"][i],[x doubleValue]]];
        }];
        c.detailTextLabel.text=reasons.count?[reasons componentsJoinedByString:@"  ·  "]:track[@"artist"];
    }else{
        NSString *key=[self key:ip];
        c.textLabel.text=@{@"theme":@"Tema",@"shape":@"Portadas",@"still":@"Reducir movimiento",@"language":@"Idioma de las canciones",@"others":@"Solo otros artistas"}[key];
        NSArray *items=[self choices:key];
        if(items){c.detailTextLabel.text=items[MIN(items.count-1,[_options[key] unsignedIntegerValue])];c.accessoryType=UITableViewCellAccessoryDisclosureIndicator;}
        else{UISwitch *sw=[UISwitch new];sw.on=[_options[key] boolValue];sw.accessibilityIdentifier=key;
            [sw addTarget:self action:@selector(toggle:) forControlEvents:UIControlEventValueChanged];c.accessoryView=sw;}
    }
    return c;
}
- (void)tableView:(UITableView *)tv didSelectRowAtIndexPath:(NSIndexPath *)ip{
    [tv deselectRowAtIndexPath:ip animated:YES];if(ip.section!=1&&ip.section!=2)return;
    NSString *key=[self key:ip];NSArray *items=[self choices:key];if(!items)return;
    UIAlertController *p=[UIAlertController alertControllerWithTitle:[tv cellForRowAtIndexPath:ip].textLabel.text message:nil preferredStyle:UIAlertControllerStyleAlert];
    [items enumerateObjectsUsingBlock:^(NSString *name,NSUInteger i,BOOL *stop){
        [p addAction:[UIAlertAction actionWithTitle:name style:UIAlertActionStyleDefault handler:^(UIAlertAction *a){self.options[key]=@(i);[tv reloadData];}]];
    }]; [p addAction:[UIAlertAction actionWithTitle:@"Cancelar" style:UIAlertActionStyleCancel handler:nil]];
    [self presentViewController:p animated:YES completion:nil];
}
@end

@interface SXMenu : UITableViewController
@property(nonatomic,weak) UIViewController *host;
@property(nonatomic,copy) NSArray *groups;
@end
@implementation SXMenu
- (void)viewDidLoad{
    [super viewDidLoad];
    self.title=@"iSonexo";
    self.navigationItem.rightBarButtonItem=[[UIBarButtonItem alloc]initWithBarButtonSystemItem:UIBarButtonSystemItemDone target:self action:@selector(close)];
    self.tableView.backgroundColor=night();self.tableView.separatorColor=[UIColor colorWithWhite:1 alpha:.08];
    self.tableView.rowHeight=UITableViewAutomaticDimension; self.tableView.estimatedRowHeight=66;
    NSString *version=[NSBundle.mainBundle objectForInfoDictionaryKey:@"CFBundleShortVersionString"];
    _groups=@[
     @[@[@"Mi órbita",@"Galaxias guardadas y enlaces",@"sparkles",@1],
       @[@"Comparar",@"Ficha y mayor afinidad",@"chart.bar.xaxis",@12],
       @[@"Explorar",@"Artistas, géneros e importar listas",@"safari",@2],
       @[@"Listas y cola",@"Historial y próximas canciones",@"music.note.list",@3],
       @[@"Conexiones",@"Afinidad, filtros y aspecto del mapa",@"slider.horizontal.3",@4]],
     @[@[@"Reproducción",@"Fuentes y servicios de música",@"play.circle",@5],
       @[@"Letras",@"Seguir la canción actual",@"quote.bubble",@6],
       @[@"Enviar a TV",@"Vincular pantalla con código",@"tv",@13],
       @[@"Exportar",@"Póster, video y pantalla externa",@"square.and.arrow.up",@7]],
     @[@[@"Vincular sonexo.app",@"Importar música y actividad",@"link",@8],
       @[@"Cuenta de Google",@"Identidad en este dispositivo",@"person.crop.circle",@16],
       @[@"Spotify Connect",@"Controlar un dispositivo activo",@"hifispeaker",@14],
       @[@"Perfil portátil",@"Importar o guardar con contraseña",@"lock.doc",@15],
       @[@"Biblioteca en GitHub",@"Respaldo y sincronización",@"lock.icloud",@9]],
     @[@[@"Actualizaciones",[NSString stringWithFormat:@"Versión %@  ·  BariStore",version],@"arrow.down.circle",@10],
       @[@"Privacidad",@"Datos y permisos de iSonexo",@"hand.raised",@11]]];
}
- (void)close{[self dismissViewControllerAnimated:YES completion:nil];}
- (NSInteger)numberOfSectionsInTableView:(UITableView *)tv{return _groups.count;}
- (NSInteger)tableView:(UITableView *)tv numberOfRowsInSection:(NSInteger)s{return [_groups[s] count];}
- (NSString *)tableView:(UITableView *)tv titleForHeaderInSection:(NSInteger)s{return @[@"Tu música",@"Reproductor",@"Mi perfil",@"Aplicación"][s];}
- (UITableViewCell *)tableView:(UITableView *)tv cellForRowAtIndexPath:(NSIndexPath *)ip{
    UITableViewCell *c=[[UITableViewCell alloc]initWithStyle:UITableViewCellStyleSubtitle reuseIdentifier:nil];
    NSArray *entry=_groups[ip.section][ip.row];c.backgroundColor=panel();
    UIListContentConfiguration *cfg=[UIListContentConfiguration subtitleCellConfiguration];
    cfg.text=entry[0];cfg.secondaryText=entry[1];cfg.secondaryTextProperties.color=UIColor.secondaryLabelColor;
    cfg.image=[UIImage systemImageNamed:entry[2]];cfg.imageProperties.tintColor=mint();
    cfg.directionalLayoutMargins=NSDirectionalEdgeInsetsMake(12,16,12,12);
    c.contentConfiguration=cfg;c.accessoryType=UITableViewCellAccessoryDisclosureIndicator;return c;
}
- (void)tableView:(UITableView *)tv didSelectRowAtIndexPath:(NSIndexPath *)ip{
    NSInteger k=[_groups[ip.section][ip.row][3] integerValue];UIViewController *h=_host;
    [self dismissViewControllerAnimated:YES completion:^{route(h,k);}];
}
@end
void SXShowMenu(UIViewController *host){
    SXMenu *m=[[SXMenu alloc]initWithStyle:UITableViewStyleInsetGrouped];m.host=host;
    sheet(host,m);
}
static void openMusic(NSString *prefix){
    NSDictionary *t=SXTrack();
    NSString *query=[NSString stringWithFormat:@"%@ %@",t[@"artist"],t[@"title"]];
    NSString *term=[query stringByAddingPercentEncodingWithAllowedCharacters:NSCharacterSet.alphanumericCharacterSet];
    NSURL *url=[NSURL URLWithString:[prefix stringByAppendingString:term]];
    if(url)[UIApplication.sharedApplication openURL:url options:@{} completionHandler:nil];
}
void SXOpenSources(UIViewController *host){
    NSDictionary *t=SXTrack(); NSDictionary *o=SXCall(@"options",nil);
    BOOL offline=[o[@"offline"] boolValue];
    UIAlertController *p=[UIAlertController alertControllerWithTitle:@"Reproducción" message:t[@"title"] preferredStyle:UIAlertControllerStyleActionSheet];
    void (^line)(NSString *,void(^)(void))=^(NSString *title,void(^act)(void)){
        [p addAction:[UIAlertAction actionWithTitle:title style:UIAlertActionStyleDefault handler:^(UIAlertAction *a){dispatch_async(dispatch_get_main_queue(),act);}]];
    };
    if (!offline) {
        line(@"Muestra de Apple o archivo local",^{pref(@"source",@0);SXCall(@"usePreview",nil);});
        for(NSNumber *option in @[@1,@2]){
            NSString *name=option.integerValue==1?@"YouTube · Video":@"YouTube Music · Preferir portada";
            line(name,^{
                pref(@"source",option);
                if([SXCall(@"canVideo",nil) boolValue]) SXCall(@"tap",@11);
                else openMusic(option.integerValue==1?@"https://www.youtube.com/results?search_query=":@"https://music.youtube.com/search?q=");
            });
        }
        line(@"Buscar en YouTube Music",^{openMusic(@"https://music.youtube.com/search?q=");});
        line(@"Buscar en Spotify",^{openMusic(@"https://open.spotify.com/search/");});
        line(@"Buscar en Apple Music",^{openMusic(@"https://music.apple.com/us/search?term=");});
    }
    line(@"Importar desde Archivos",^{SXCall(@"tap",@3);});
    line([o[@"auto"] boolValue]?@"Desactivar reproducción continua":@"Continuar por afinidad",^{pref(@"auto",@(![o[@"auto"] boolValue]));});
    line([o[@"repeat"] boolValue]?@"Desactivar repetición":@"Repetir canción",^{pref(@"repeat",@(![o[@"repeat"] boolValue]));});
    line(offline?@"Activar consultas en línea":@"Usar solo música local",^{pref(@"offline",@(!offline));});
    [p addAction:[UIAlertAction actionWithTitle:@"Cancelar" style:UIAlertActionStyleCancel handler:nil]];
    p.popoverPresentationController.sourceView=host.view;
    p.popoverPresentationController.sourceRect=CGRectMake(CGRectGetMidX(host.view.bounds),CGRectGetMaxY(host.view.bounds)-80,1,1);
    [host presentViewController:p animated:YES completion:nil];
}
static void route(UIViewController *host, NSInteger key){
    if(!host||host.presentedViewController)return;
    if([SXCall(@"options",nil)[@"offline"] boolValue] && (key==6||key==10||key==11||key==13||key==14)){
        alert(host,@"Modo local",@"En Reproducción activa las consultas en línea para continuar.");return;
    }
    switch(key){
        case 1:SXShowOrbit(host);break;
        case 2:SXShowExplore(host);break;
        case 3:SXShowLists(host);break;
        case 4:sheet(host,[[SXSettings alloc]initWithStyle:UITableViewStyleInsetGrouped]);break;
        case 5:SXOpenSources(host);break;
        case 6:SXShowLyrics(host);break;
        case 7:SXShowExport(host);break;
        case 8:SXShowWebLink(host);break;
        case 9:SXShowGitHub(host);break;
        case 10:SXCheckUpdates(host,YES);break;
        case 12:SXShowCompare(host);break;
        case 13:SXShowTV(host);break;
        case 14:SXShowSpotify(host);break;
        case 15:SXShowProfiles(host);break;
        case 16:SXShowGoogle(host);break;
        case 11:[UIApplication.sharedApplication openURL:[NSURL URLWithString:@"https://github.com/Ludwiing/sonexo-native/blob/ios-native/ios/PRIVACY.md"] options:@{} completionHandler:nil];break;
    }
}
void SXPresent(UIViewController *host,NSInteger tag){
    dispatch_async(dispatch_get_main_queue(), ^{
        if(host.presentedViewController)return;
        switch (tag){
            case 17:SXShowMenu(host);break;
            case 18:route(host,6);break;
            case 19:route(host,4);break;
            case 28:route(host,5);break;
            case 29:route(host,1);break;
        }
    });
}

#if TARGET_OS_SIMULATOR
// Simulator-only integration exercise. The host launches an isolated device
// with no account, waits for the two local tracks and then opens these sheets.
static void smokePanel(UIViewController *h, NSUInteger idx) {
    NSArray *panels=@[@0,@1,@2,@3,@4,@7,@12];
    if (idx==panels.count) {
        NSURL *url=[[NSFileManager.defaultManager URLsForDirectory:NSDocumentDirectory inDomains:NSUserDomainMask].firstObject URLByAppendingPathComponent:@"Screens.ok"];
        [@"map, menu, orbit, explorer, playlists, settings, export, comparison" writeToURL:url atomically:YES encoding:NSUTF8StringEncoding error:nil];
        return;
    }
    NSInteger key=[panels[idx] integerValue];
    if(!key) SXShowMenu(h); else route(h,key);
    dispatch_after(dispatch_time(DISPATCH_TIME_NOW, NSEC_PER_SEC), dispatch_get_main_queue(), ^{
        UIViewController *presented=h.presentedViewController;
        if(!presented.viewIfLoaded.window || [presented isKindOfClass:UIAlertController.class] ||
           CGRectGetWidth(presented.view.bounds)<200 || CGRectGetHeight(presented.view.bounds)<180){
            NSLog(@"Invalid sheet %ld. Aborting the simulator check.",(long)key);abort();
        }
        UIView *v=presented.view;
        UIGraphicsImageRendererFormat *fmt=[UIGraphicsImageRendererFormat defaultFormat];fmt.scale=1;
        UIGraphicsImageRenderer *render=[[UIGraphicsImageRenderer alloc]initWithBounds:v.bounds format:fmt];
        NSData *png=[render PNGDataWithActions:^(UIGraphicsImageRendererContext *ctx){
            [v drawViewHierarchyInRect:v.bounds afterScreenUpdates:YES];
        }];
        NSURL *folder=[NSFileManager.defaultManager URLsForDirectory:NSDocumentDirectory inDomains:NSUserDomainMask].firstObject;
        [png writeToURL:[folder URLByAppendingPathComponent:[NSString stringWithFormat:@"Panel-%ld.png",(long)key]] atomically:YES];
        [h dismissViewControllerAnimated:NO completion:^{
            dispatch_async(dispatch_get_main_queue(), ^{smokePanel(h,idx+1);});
        }];
    });
}
void SXExerciseUI(UIViewController *h){
    static BOOL started;
    if(started)return;
    started=YES;
    dispatch_after(dispatch_time(DISPATCH_TIME_NOW,NSEC_PER_SEC),dispatch_get_main_queue(),^{smokePanel(h,0);});
}
#endif
