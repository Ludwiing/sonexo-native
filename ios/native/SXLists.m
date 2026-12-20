// Playback lists are projections of Rust's local library, never separate copies
// of recordings. Edits use stable track IDs and reject stale lists.
#import "SXBridge.h"
#import <stdlib.h>

typedef NS_ENUM(NSInteger, SXLPage) { SXLHome, SXLQueue, SXLSaved, SXLHistory, SXLCustom };

static NSArray *SXLArray(id value) { return [value isKindOfClass:NSArray.class] ? value : @[]; }
static BOOL SXLOK(id value) { return [value isKindOfClass:NSNumber.class] && [value boolValue]; }
static NSArray *SXLIDs(NSArray *tracks) {
    NSMutableArray *ids=[NSMutableArray arrayWithCapacity:tracks.count];
    for (NSDictionary *t in tracks) if ([t[@"id"] isKindOfClass:NSString.class] && [t[@"id"] length]) [ids addObject:t[@"id"]];
    return ids;
}
static NSDictionary *SXLFind(NSString *name) {
    for (NSDictionary *item in SXPlaylists()) if ([item[@"title"] isEqual:name]) return item;
    return nil;
}
static void SXLNotice(UIViewController *host, NSString *text) {
    UIAlertController *a=[UIAlertController alertControllerWithTitle:@"Listas de reproducción" message:text
                                                    preferredStyle:UIAlertControllerStyleAlert];
    [a addAction:[UIAlertAction actionWithTitle:@"Aceptar" style:UIAlertActionStyleDefault handler:nil]];
    [host presentViewController:a animated:YES completion:nil];
}
static void SXLConfirm(UIViewController *host,NSString *text, NSString *label, void (^answer)(void)) {
    UIAlertController *a=[UIAlertController alertControllerWithTitle:text message:nil preferredStyle:UIAlertControllerStyleAlert];
    [a addAction:[UIAlertAction actionWithTitle:@"Cancelar" style:UIAlertActionStyleCancel handler:nil]];
    [a addAction:[UIAlertAction actionWithTitle:label style:UIAlertActionStyleDestructive handler:^(UIAlertAction *action){answer();}]];
    [host presentViewController:a animated:YES completion:nil];
}
static UITableViewCell *SXLCell(UITableView *table,NSString *title,NSString *subtitle,NSString *symbol,BOOL arrow) {
    UITableViewCell *cell=[table dequeueReusableCellWithIdentifier:@"list"];
    if (!cell) cell=[[UITableViewCell alloc] initWithStyle:UITableViewCellStyleSubtitle reuseIdentifier:@"list"];
    UIListContentConfiguration *c=UIListContentConfiguration.subtitleCellConfiguration;
    c.text=title; c.secondaryText=subtitle;
    c.textProperties.numberOfLines=1; c.secondaryTextProperties.numberOfLines=1;
    c.image=symbol ? [UIImage systemImageNamed:symbol] : nil;
    c.imageProperties.tintColor=table.tintColor;
    c.secondaryTextProperties.color=UIColor.secondaryLabelColor;
    cell.contentConfiguration=c;
    cell.accessoryType=arrow?UITableViewCellAccessoryDisclosureIndicator:UITableViewCellAccessoryNone;
    cell.accessoryView=nil;
    cell.selectionStyle=UITableViewCellSelectionStyleDefault;
    return cell;
}
static NSString *SXLCount(NSUInteger count){
    return count==1 ? @"1 canción" : [NSString stringWithFormat:@"%lu canciones",(unsigned long)count];
}
@interface SXLPicker : UITableViewController <UISearchResultsUpdating>
@property(nonatomic,copy) NSArray *catalog;
@property(nonatomic,copy) NSArray *matches;
@property(nonatomic,strong) NSMutableOrderedSet *chosen;
@property(nonatomic,copy) void (^completion)(NSArray *);
@end
@implementation SXLPicker
- (void)viewDidLoad {
    [super viewDidLoad];
    self.title=@"Elegir canciones";
    self.chosen=[NSMutableOrderedSet orderedSet];
    self.matches=self.catalog;
    UISearchController *search=[[UISearchController alloc] initWithSearchResultsController:nil];
    search.searchResultsUpdater=self; search.obscuresBackgroundDuringPresentation=NO;
    search.searchBar.placeholder=@"Canción, álbum o artista";
    self.navigationItem.searchController=search;
    self.navigationItem.hidesSearchBarWhenScrolling=NO;
    self.definesPresentationContext=YES;
    self.navigationItem.rightBarButtonItem=[[UIBarButtonItem alloc] initWithTitle:@"Añadir" style:UIBarButtonItemStyleDone
                                                                         target:self action:@selector(add)];
    self.navigationItem.rightBarButtonItem.enabled=NO;
    self.tableView.keyboardDismissMode=UIScrollViewKeyboardDismissModeOnDrag;
}
- (void)add {
    self.navigationItem.searchController.active=NO;
    NSArray *items=self.chosen.array;
    void (^callback)(NSArray *)=self.completion;
    [self.navigationController popViewControllerAnimated:YES];
    id<UIViewControllerTransitionCoordinator> transition=self.transitionCoordinator;
    if (!transition || ![transition animateAlongsideTransition:nil completion:^(id<UIViewControllerTransitionCoordinatorContext> context){
        if (!context.isCancelled) callback(items);
    }]) dispatch_async(dispatch_get_main_queue(),^{ callback(items); });
}
- (void)updateSearchResultsForSearchController:(UISearchController *)search {
    NSString *q=[search.searchBar.text stringByTrimmingCharactersInSet:NSCharacterSet.whitespaceAndNewlineCharacterSet];
    self.matches=!q.length ? self.catalog : [self.catalog filteredArrayUsingPredicate:[NSPredicate predicateWithBlock:^BOOL(NSDictionary *row,NSDictionary *bindings) {
        for (NSString *key in @[@"title",@"artist",@"album"]) if ([row[key] localizedStandardContainsString:q]) return YES;
        return NO;
    }]];
    [self.tableView reloadData];
}
- (NSInteger)tableView:(UITableView *)table numberOfRowsInSection:(NSInteger)section { return self.matches.count; }
- (UITableViewCell *)tableView:(UITableView *)table cellForRowAtIndexPath:(NSIndexPath *)path {
    NSDictionary *row=self.matches[path.row];
    UITableViewCell *cell=SXLCell(table,row[@"title"],row[@"artist"],nil,NO);
    if ([self.chosen containsObject:row]) cell.accessoryType=UITableViewCellAccessoryCheckmark;
    return cell;
}
- (void)tableView:(UITableView *)table didSelectRowAtIndexPath:(NSIndexPath *)index {
    [table deselectRowAtIndexPath:index animated:YES];
    NSDictionary *track=self.matches[index.row];
    if ([self.chosen containsObject:track]) [self.chosen removeObject:track]; else [self.chosen addObject:track];
    self.navigationItem.rightBarButtonItem.enabled=self.chosen.count>0;
    self.navigationItem.rightBarButtonItem.title=[NSString stringWithFormat:@"Añadir (%lu)",(unsigned long)self.chosen.count];
    [table reloadRowsAtIndexPaths:@[index] withRowAnimation:UITableViewRowAnimationNone];
}
@end

@interface SXLController : UITableViewController
@property(nonatomic) SXLPage page;
@property(nonatomic,copy) NSString *listName;
@property(nonatomic,copy) NSArray<NSDictionary *> *rows;
@property(nonatomic) BOOL loop;
@end
@implementation SXLController
- (BOOL)editable {return self.page==SXLQueue || self.page==SXLCustom;}
- (NSArray *)live {
    switch (self.page) {
        case SXLHome:return SXLArray(SXPlaylists());
        case SXLQueue:return SXLArray(SXCall(@"queue",nil));
        case SXLSaved:return SXLArray(SXSavedTracks());
        case SXLHistory:return SXLArray(SXCall(@"history",nil));
        case SXLCustom:return SXLArray(SXLFind(self.listName)[@"tracks"]);
    }
    return @[];
}
- (void)refresh {
    self.rows=[self live];
    if (self.page==SXLQueue) self.loop=SXLOK(SXCall(@"options",nil)[@"loop"]);
    [self.tableView reloadData];
}
- (void)viewWillAppear:(BOOL)animated { [super viewWillAppear:animated]; [self refresh]; }
- (void)done { [self dismissViewControllerAnimated:YES completion:nil]; }
- (void)open:(SXLPage)page name:(NSString *)name {
    SXLController *child=[[SXLController alloc] initWithStyle:UITableViewStyleInsetGrouped];
    child.page=page; child.listName=name;
    [self.navigationController pushViewController:child animated:YES];
}
- (void)writeError { [self refresh]; SXLNotice(self,@"No se pudo guardar el cambio. Comprueba el espacio disponible."); }
- (BOOL)commit:(NSArray *)next {
    if (next.count>5000) { [self refresh]; SXLNotice(self,@"El límite es de 5000 canciones. Elige menos canciones."); return NO; }
    if (self.page==SXLCustom && !SXLFind(self.listName)) { [self refresh]; SXLNotice(self,@"La lista ya no está disponible."); return NO; }
    if (![SXLIDs(self.rows) isEqualToArray:SXLIDs([self live])]) {
        [self refresh]; SXLNotice(self,@"La lista cambió durante la reproducción. Ya está actualizada. Intenta el cambio de nuevo."); return NO;
    }
    NSArray *ids=SXLIDs(next);
    id result=self.page==SXLQueue ? SXCall(@"queueSet",@{@"ids":ids,@"loop":@(self.loop)}) :
                                    SXCall(@"replaceList",@{@"title":self.listName,@"ids":ids});
    if (!SXLOK(result)) { [self writeError]; return NO; }
    self.rows=next;
    return YES;
}
- (void)append:(NSArray *)tracks {
    if (!tracks.count) { SXLNotice(self,@"No hay canciones disponibles para añadir."); return; }
    NSMutableArray *next=self.rows.mutableCopy;
    NSMutableSet *seen=[NSMutableSet setWithArray:SXLIDs(next)];
    for (NSDictionary *track in tracks) {
        NSString *key=track[@"id"];
        if (!key.length || (self.page==SXLCustom && [seen containsObject:key])) continue;
        [next addObject:track]; [seen addObject:key];
    }
    if (next.count==self.rows.count) { SXLNotice(self,@"Las canciones ya están en esta lista."); return; }
    if ([self commit:next]) [self.tableView reloadData];
}
- (void)pick {
    SXLPicker *picker=[[SXLPicker alloc] initWithStyle:UITableViewStyleInsetGrouped];
    picker.catalog=SXLArray(SXTracks());
    __weak typeof(self) weakSelf=self;
    picker.completion=^(NSArray *selected){ [weakSelf append:selected]; };
    [self.navigationController pushViewController:picker animated:YES];
}
- (void)viewDidLoad {
    [super viewDidLoad];
    self.title=self.listName ?: @[@"Listas y reproducción",@"Cola",@"Guardados",@"Historial",@"Lista"][self.page];
    if (self.page==SXLHome) {
        self.navigationItem.rightBarButtonItem=[[UIBarButtonItem alloc] initWithBarButtonSystemItem:UIBarButtonSystemItemDone target:self action:@selector(done)];
    }
    if ([self editable]) {
        __weak typeof(self) weakSelf=self;
        NSArray *menu=@[
            [UIAction actionWithTitle:@"Elegir canciones" image:[UIImage systemImageNamed:@"magnifyingglass"] identifier:nil handler:^(UIAction *a){ [weakSelf pick]; }],
            [UIAction actionWithTitle:@"Canción actual" image:[UIImage systemImageNamed:@"music.note"] identifier:nil handler:^(UIAction *a){
                NSDictionary *track=SXTrack(); [weakSelf append:track?@[track]:@[]];
            }],
            [UIAction actionWithTitle:@"Conexiones de la órbita" image:[UIImage systemImageNamed:@"circle.grid.3x3"] identifier:nil handler:^(UIAction *a){ [weakSelf append:SXNeighbors()]; }],
            [UIAction actionWithTitle:@"Todas las guardadas" image:[UIImage systemImageNamed:@"heart"] identifier:nil handler:^(UIAction *a){ [weakSelf append:SXSavedTracks()]; }]
        ];
        UIBarButtonItem *plus=[[UIBarButtonItem alloc] initWithBarButtonSystemItem:UIBarButtonSystemItemAdd target:nil action:NULL];
        plus.menu=[UIMenu menuWithTitle:@"Añadir" children:menu];
        self.navigationItem.rightBarButtonItems=@[plus,self.editButtonItem];
    }
}
- (void)loopChanged:(UISwitch *)control {
    self.loop=control.isOn;
    if (self.page==SXLQueue && self.rows.count) [self commit:self.rows];
}
- (void)playFrom:(NSUInteger)start shuffled:(BOOL)shuffle {
    if (start>=self.rows.count) { SXLNotice(self,@"La lista todavía está vacía."); return; }
    if (self.page==SXLQueue && ![SXLIDs(self.rows) isEqualToArray:SXLIDs([self live])]) {
        [self refresh]; SXLNotice(self,@"La cola avanzó. Selecciona de nuevo la canción."); return;
    }
    NSMutableArray *ids=[SXLIDs(self.rows) mutableCopy];
    if (ids.count>5000) { SXLNotice(self,@"La cola admite hasta 5000 canciones. Crea una lista más corta."); return; }
    if (start>0) {
        NSRange prefix=NSMakeRange(0,start);
        if (self.loop) [ids addObjectsFromArray:[ids subarrayWithRange:prefix]];
        [ids removeObjectsInRange:prefix];
    }
    if (shuffle) for (NSUInteger i=ids.count; i>1; i--) [ids exchangeObjectAtIndex:i-1 withObjectAtIndex:arc4random_uniform((uint32_t)i)];
    NSMutableDictionary *options=[SXCall(@"options",nil) mutableCopy];
    if (SXLOK(options[@"repeat"])) {
        options[@"repeat"]=@NO;
        if (!SXLOK(SXCall(@"setOptions",options))) { [self writeError]; return; }
    }
    if (!SXLOK(SXCall(@"queueSet",@{@"ids":ids,@"loop":@(self.loop)}))) { [self writeError]; return; }
    if (SXLOK(SXCall(@"beginQueue",nil))) [self done]; else { [self refresh]; SXLNotice(self,@"No se pudo iniciar la reproducción."); }
}
- (void)nameList:(NSString *)old tracks:(NSArray *)tracks {
    UIAlertController *alert=[UIAlertController alertControllerWithTitle:old?@"Cambiar nombre":@"Nueva lista"
        message:nil preferredStyle:UIAlertControllerStyleAlert];
    [alert addTextFieldWithConfigurationHandler:^(UITextField *field){ field.placeholder=@"Nombre"; field.text=old; }];
    [alert addAction:[UIAlertAction actionWithTitle:@"Cancelar" style:UIAlertActionStyleCancel handler:nil]];
    __weak UIAlertController *weakAlert=alert;
    [alert addAction:[UIAlertAction actionWithTitle:@"Guardar" style:UIAlertActionStyleDefault handler:^(UIAlertAction *action) {
        NSString *name=[weakAlert.textFields.firstObject.text stringByTrimmingCharactersInSet:NSCharacterSet.whitespaceAndNewlineCharacterSet];
        if ([name isEqual:old]) return;
        if (!name.length || name.length>240 || [name rangeOfCharacterFromSet:NSCharacterSet.controlCharacterSet].location!=NSNotFound) {
            SXLNotice(self,@"Escribe un nombre de entre 1 y 240 caracteres."); return;
        }
        if (SXLFind(name)) { SXLNotice(self,@"Ya existe una lista con ese nombre."); return; }
        if (tracks.count>5000) { SXLNotice(self,@"Una lista admite hasta 5000 canciones."); return; }
        id result=old ? SXCall(@"renameList",@{@"title":old,@"newTitle":name}) :
                        SXCall(@"replaceList",@{@"title":name,@"ids":SXLIDs(tracks)});
        if (!SXLOK(result)) { [self writeError]; return; }
        [self refresh];
        if (!old) [self open:SXLCustom name:name];
    }]];
    [self presentViewController:alert animated:YES completion:nil];
}
- (NSInteger)numberOfSectionsInTableView:(UITableView *)table { return 2; }
- (NSInteger)tableView:(UITableView *)table numberOfRowsInSection:(NSInteger)section {
    if (section==1) return self.rows.count+(self.page==SXLHome?1:0);
    if (self.page==SXLHome) return 3;
    if (self.page==SXLQueue || self.page==SXLHistory) return 5;
    return self.page==SXLSaved ? 4 : 3;
}
- (NSString *)tableView:(UITableView *)table titleForHeaderInSection:(NSInteger)section {
    if (section==0) return self.page==SXLHome?@"Biblioteca":@"Reproducción";
    return self.page==SXLHome?@"Mis listas":SXLCount(self.rows.count);
}
- (NSString *)tableView:(UITableView *)table titleForFooterInSection:(NSInteger)section {
    if (self.page==SXLHome) return section && self.rows.count ? @"Desliza una lista para cambiarle el nombre o eliminarla." : nil;
    if (section==0) return self.rows.count ? @"Al reproducir se reemplaza la cola y se desactiva la repetición de una sola canción." : nil;
    if (!self.rows.count) return [self editable] ? @"Usa + para añadir canciones." : @"Todavía no hay canciones aquí.";
    return [self editable] ? @"Pulsa Editar para reordenar canciones o quitarlas de la lista." : nil;
}
- (UITableViewCell *)tableView:(UITableView *)table cellForRowAtIndexPath:(NSIndexPath *)index {
    NSInteger i=index.row;
    if (self.page==SXLHome) {
        if (index.section==0) return SXLCell(table,@[@"Cola",@"Guardados",@"Historial"][i],nil,
                                            @[@"text.line.first.and.arrowtriangle.forward",@"heart",@"clock"][i],YES);
        if (!i) return SXLCell(table,@"Crear lista",nil,@"plus.circle",NO);
        NSDictionary *item=self.rows[i-1];
        return SXLCell(table,item[@"title"],SXLCount([item[@"tracks"] count]),@"music.note.list",YES);
    }
    if (index.section==0) {
        if (i==0) return SXLCell(table,@"Reproducir en orden",nil,@"play.fill",NO);
        if (i==1) return SXLCell(table,@"Reproducir en aleatorio",nil,@"shuffle",NO);
        if (i==2) {
            UITableViewCell *cell=SXLCell(table,@"Repetir la lista",nil,@"repeat",NO);
            UISwitch *toggle=[UISwitch new]; toggle.on=self.loop; toggle.accessibilityLabel=@"Repetir la lista";
            [toggle addTarget:self action:@selector(loopChanged:) forControlEvents:UIControlEventValueChanged];
            cell.accessoryView=toggle; cell.selectionStyle=UITableViewCellSelectionStyleNone;
            return cell;
        }
        if (i==3) return SXLCell(table,@"Guardar como lista",nil,@"plus.rectangle.on.folder",NO);
        return SXLCell(table,self.page==SXLQueue?@"Vaciar cola":@"Borrar historial",nil,@"trash",NO);
    }
    NSDictionary *track=self.rows[i];
    NSString *artist=[track[@"artist"] length] ? track[@"artist"] : @"Mi música";
    NSString *caption=[NSString stringWithFormat:@"%ld  ·  %@",(long)i+1,artist];
    return SXLCell(table,track[@"title"],caption,[track[@"local"] boolValue]?@"folder":@"music.note",NO);
}
- (void)tableView:(UITableView *)table didSelectRowAtIndexPath:(NSIndexPath *)index {
    [table deselectRowAtIndexPath:index animated:YES];
    NSInteger i=index.row;
    if (self.page==SXLHome) {
        if (index.section==0) [self open:(SXLPage)(i+1) name:nil];
        else if (i==0) [self nameList:nil tracks:@[]];
        else [self open:SXLCustom name:self.rows[i-1][@"title"]];
        return;
    }
    if (index.section) { [self playFrom:i shuffled:NO]; return; }
    if (i<=1) { [self playFrom:0 shuffled:i==1]; return; }
    if (i==3) [self nameList:nil tracks:self.rows];
    if (i==4) {
        BOOL queue=self.page==SXLQueue;
        SXLConfirm(self,queue?@"¿Vaciar la cola?":@"¿Borrar el historial?",queue?@"Vaciar":@"Borrar",^{
            if (queue) { self.loop=NO; if (![self commit:@[]]) return; }
            else if (!SXLOK(SXCall(@"clearHistory",nil))) { [self writeError]; return; }
            [self refresh];
        });
    }
}
- (BOOL)tableView:(UITableView *)table canEditRowAtIndexPath:(NSIndexPath *)p {
    return p.section==1 && ((self.page==SXLHome && p.row>0) || [self editable] || self.page==SXLSaved);
}
- (BOOL)tableView:(UITableView *)table canMoveRowAtIndexPath:(NSIndexPath *)p {
    return p.section==1 && [self editable];
}
- (NSIndexPath *)tableView:(UITableView *)table targetIndexPathForMoveFromRowAtIndexPath:(NSIndexPath *)source toProposedIndexPath:(NSIndexPath *)destination {
    return destination.section==1 && destination.row<(NSInteger)self.rows.count ? destination : source;
}
- (void)tableView:(UITableView *)table moveRowAtIndexPath:(NSIndexPath *)source toIndexPath:(NSIndexPath *)destination {
    if (source.section!=1 || destination.section!=1 || ![self editable]) { [self refresh]; return; }
    NSMutableArray *next=self.rows.mutableCopy;
    id row=next[source.row]; [next removeObjectAtIndex:source.row]; [next insertObject:row atIndex:destination.row];
    [self commit:next];
    dispatch_async(dispatch_get_main_queue(),^{ [self.tableView reloadData]; });
}
- (void)removeAt:(NSIndexPath *)index {
    if (self.page==SXLSaved) {
        if (!SXLOK(SXCall(@"save",@{@"id":self.rows[index.row][@"id"],@"save":@NO}))) { [self writeError]; return; }
    } else if ([self editable]) {
        NSMutableArray *next=self.rows.mutableCopy;
        [next removeObjectAtIndex:index.row];
        if (![self commit:next]) return;
    }
    [self refresh];
}
- (void)tableView:(UITableView *)table commitEditingStyle:(UITableViewCellEditingStyle)style forRowAtIndexPath:(NSIndexPath *)index {
    if (style==UITableViewCellEditingStyleDelete && index.section==1 && self.page!=SXLHome) [self removeAt:index];
}
- (UISwipeActionsConfiguration *)tableView:(UITableView *)table trailingSwipeActionsConfigurationForRowAtIndexPath:(NSIndexPath *)index {
    if (![self tableView:table canEditRowAtIndexPath:index]) return nil;
    __weak typeof(self) weakSelf=self;
    NSString *name=self.page==SXLHome ? self.rows[index.row-1][@"title"] : nil;
    UIContextualAction *remove=[UIContextualAction contextualActionWithStyle:UIContextualActionStyleDestructive
        title:name?@"Eliminar":@"Quitar" handler:^(UIContextualAction *action, UIView *source, void (^finish)(BOOL)) {
            finish(YES);
            if (name) {
                SXLConfirm(weakSelf,[NSString stringWithFormat:@"¿Eliminar la lista «%@»?",name],@"Eliminar",^{
                    if (SXLOK(SXCall(@"removeList",name))) [weakSelf refresh]; else [weakSelf writeError];
                });
            } else [weakSelf removeAt:index];
        }];
    UIContextualAction *rename=[UIContextualAction contextualActionWithStyle:UIContextualActionStyleNormal
        title:@"Renombrar" handler:^(UIContextualAction *action, UIView *source, void (^finish)(BOOL)) {
            finish(YES); [weakSelf nameList:name tracks:nil];
        }];
    UISwipeActionsConfiguration *config=[UISwipeActionsConfiguration configurationWithActions:name?@[remove,rename]:@[remove]];
    config.performsFirstActionWithFullSwipe=NO;
    return config;
}
@end

void SXShowLists(UIViewController *host) {
    if (!NSThread.isMainThread) { dispatch_async(dispatch_get_main_queue(),^{ SXShowLists(host); }); return; }
    if (!host || host.presentedViewController) return;
    SXLController *controller=[[SXLController alloc] initWithStyle:UITableViewStyleInsetGrouped];
    UINavigationController *navigation=[[UINavigationController alloc] initWithRootViewController:controller];
    navigation.modalPresentationStyle=UIModalPresentationFormSheet;
    navigation.overrideUserInterfaceStyle=UIUserInterfaceStyleDark;
    navigation.view.tintColor=[UIColor colorWithRed:.48 green:.89 blue:1 alpha:1];
    [host presentViewController:navigation animated:YES completion:nil];
}
