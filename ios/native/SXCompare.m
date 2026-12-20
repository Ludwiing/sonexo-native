// Song cards and comparison. The score, shared traits and weights come from
// the same Rust model as the main orbit. A comparison never starts playback.
#import "SXBridge.h"
#import <QuartzCore/QuartzCore.h>
#import <math.h>

static UIColor *CMMint(void) { return [UIColor colorWithRed:.32 green:.89 blue:.85 alpha:1]; }
static UIColor *CMNight(void) { return [UIColor colorWithRed:.035 green:.05 blue:.11 alpha:1]; }
static NSString *CMText(id value) {
    if (![value isKindOfClass:NSString.class]) return @"";
    return [value stringByTrimmingCharactersInSet:NSCharacterSet.whitespaceAndNewlineCharacterSet];
}
static double CMNumber(id n) {
    return [n isKindOfClass:NSNumber.class] && isfinite([n doubleValue]) ? [n doubleValue] : 0;
}
static NSArray *CMArray(id x) { return [x isKindOfClass:NSArray.class] ? x : @[]; }
static NSString *CMJoin(NSArray *items) {
    NSMutableArray *result = [NSMutableArray new];
    for (id item in items) if (CMText(item).length) [result addObject:CMText(item)];
    return [result componentsJoinedByString:@" · "];
}
static id CMAt(NSArray *items, NSUInteger index) {
    return index < items.count ? items[index] : nil;
}
static NSString *CMCaption(NSDictionary *track) {
    NSInteger year = (NSInteger)CMNumber(track[@"year"]);
    return CMJoin(@[CMText(track[@"artist"]), CMText(track[@"album"]), year ? @(year).stringValue : @""]);
}
static NSString *CMPercent(id x) {
    if (![x isKindOfClass:NSNumber.class]) return @"Sin datos";
    return [NSString stringWithFormat:@"%.0f %%",round(CMNumber(x))];
}
static NSDictionary *CMHighest(NSArray *neighbors, NSString *seed) {
    NSDictionary *leader = nil;
    for (NSDictionary *item in neighbors) {
        if (!CMText(item[@"id"]).length || [item[@"id"] isEqual:seed] || !CMNumber(item[@"linked"])) continue;
        // Match desktop's priority for stars, preserving Rust rank on a tie.
        BOOL star = CMNumber(item[@"star"]) != 0, previous = CMNumber(leader[@"star"]) != 0;
        if (!leader || (star && !previous) ||
            (star == previous && CMNumber(item[@"score"]) > CMNumber(leader[@"score"]))) leader = item;
    }
    return leader;
}
static NSArray *CMFilter(NSArray *songs, NSString *query, NSString *exclude) {
    NSArray *terms = [CMText(query) componentsSeparatedByCharactersInSet:NSCharacterSet.whitespaceAndNewlineCharacterSet];
    NSMutableArray *result = [NSMutableArray new];
    for (NSDictionary *song in songs) {
        if (!CMText(song[@"id"]).length || [song[@"id"] isEqual:exclude]) continue;
        if (query.length) {
            NSString *credit = [NSString stringWithFormat:@"%@ %@",CMText(song[@"title"]),CMCaption(song)];
            BOOL matches = YES;
            for (NSString *term in terms) {
                if (term.length && ![credit localizedStandardContainsString:term]) { matches = NO; break; }
            }
            if (!matches) continue;
        }
        [result addObject:song];
    }
    return result;
}
static NSArray<NSArray *> *CMInfo(NSDictionary *song) {
    NSMutableArray *fields = [NSMutableArray new];
    void (^add)(NSString *,NSString *) = ^(NSString *name, NSString *value) {
        if (value.length) [fields addObject:@[name, value]];
    };
    add(@"Artista",CMText(song[@"artist"]));
    add(@"Álbum",CMText(song[@"album"]));
    if (![CMText(song[@"album_artist"]) isEqual:CMText(song[@"artist"])])
        add(@"Artista del álbum", CMText(song[@"album_artist"]));
    if (CMNumber(song[@"number"]) > 0) add(@"Pista",[song[@"number"] stringValue]);
    if (CMNumber(song[@"year"]) > 0) add(@"Año",[song[@"year"] stringValue]);
    NSInteger duration = (NSInteger)CMNumber(song[@"catalogDuration"] ?: song[@"duration"]);
    if (duration > 0) add(@"Duración",[NSString stringWithFormat:@"%ld:%02ld",(long)(duration/60),(long)(duration%60)]);
    double bpm = CMNumber(song[@"bpm"]);
    if (bpm > 0) add(@"Tempo",[NSString stringWithFormat:@"%.1f BPM",bpm]);
    add(@"Géneros", CMJoin(CMArray(song[@"genres"])));
    add(@"Estilo", CMJoin(CMArray(song[@"tags"])));
    add(@"Idioma", CMText(song[@"language"]));
    add(@"Acordes", CMText(song[@"chords"]));
    add(@"Estructura", CMText(song[@"structure"]));
    if (CMNumber(song[@"streams"]) > 0)
        add(@"Reproducciones de catálogo",[NSNumberFormatter localizedStringFromNumber:song[@"streams"] numberStyle:NSNumberFormatterDecimalStyle]);
    if (CMNumber(song[@"local"])) add(@"Origen",@"Archivo local");
    if (CMNumber(song[@"plays"]) > 0) add(@"Reproducciones en tu perfil",[song[@"plays"] stringValue]);
    return fields;
}

BOOL SXCompareSelfTest(void) {
    NSDictionary *a = @{@"id":@"a",@"title":@"Mapa",@"linked":@YES,@"score":@99,@"star":@YES};
    NSDictionary *b = @{@"id":@"b",@"title":@"Órbita",@"artist":@"Norte",@"duration":@246,@"linked":@YES,@"score":@86.1,@"star":@YES};
    NSDictionary *c = @{@"id":@"c",@"title":@"Vista",@"linked":@YES,@"score":@86.2,@"star":@YES};
    NSArray *set = @[a,b,c];
    return CMHighest(set,@"a") == c && !CMHighest(@[a],@"a") &&
        [CMFilter(set,@"Norte Órbita",@"a") isEqual:@[b]] &&
        [CMPercent(NSNull.null) isEqual:@"Sin datos"] && [CMPercent(@0) isEqual:@"0 %"] &&
        [CMInfo(b).lastObject.lastObject isEqual:@"4:06"];
}

static UITableViewCell *CMCell(void) {
    UITableViewCell *cell = [[UITableViewCell alloc] initWithStyle:UITableViewCellStyleSubtitle reuseIdentifier:nil];
    cell.backgroundColor = [UIColor colorWithRed:.082 green:.098 blue:.176 alpha:1];
    cell.textLabel.font = [UIFont preferredFontForTextStyle:UIFontTextStyleHeadline];
    cell.textLabel.numberOfLines = 0;
    cell.textLabel.adjustsFontForContentSizeCategory = YES;
    cell.detailTextLabel.font = [UIFont preferredFontForTextStyle:UIFontTextStyleSubheadline];
    cell.detailTextLabel.textColor = UIColor.secondaryLabelColor;
    cell.detailTextLabel.numberOfLines = 0;
    cell.detailTextLabel.adjustsFontForContentSizeCategory = YES;
    return cell;
}

@interface SXComparePicker : UITableViewController <UISearchResultsUpdating>
@property(nonatomic, copy) NSArray *songs, *matches;
@property(nonatomic, copy) NSString *exclude;
@property(nonatomic, copy) void (^pick)(NSString *);
@end

@implementation SXComparePicker
- (void)viewDidLoad {
    [super viewDidLoad];
    self.title = @"Elegir canción";
    self.tableView.backgroundColor = CMNight();
    self.tableView.keyboardDismissMode = UIScrollViewKeyboardDismissModeOnDrag;
    UISearchController *search = [[UISearchController alloc] initWithSearchResultsController:nil];
    search.obscuresBackgroundDuringPresentation = NO;
    search.searchBar.placeholder = @"Canción, artista, álbum o año";
    search.searchResultsUpdater = self;
    self.navigationItem.searchController = search;
    self.navigationItem.hidesSearchBarWhenScrolling = NO;
    self.definesPresentationContext = YES;
    self.songs = SXTracks();
    [self updateSearchResultsForSearchController:search];
}
- (void)updateSearchResultsForSearchController:(UISearchController *)search {
    self.matches = CMFilter(self.songs, search.searchBar.text, self.exclude);
    [self.tableView reloadData];
}
- (NSString *)tableView:(UITableView *)table titleForHeaderInSection:(NSInteger)section {
    return self.matches.count ? @"Biblioteca y catálogo" : @"Sin coincidencias";
}
- (NSInteger)tableView:(UITableView *)table numberOfRowsInSection:(NSInteger)section {
    return self.matches.count;
}
- (UITableViewCell *)tableView:(UITableView *)table cellForRowAtIndexPath:(NSIndexPath *)ip {
    NSDictionary *track = _matches[ip.row];
    UITableViewCell *cell = [table dequeueReusableCellWithIdentifier:@"cmp"];
    if (!cell) cell = [[UITableViewCell alloc] initWithStyle:UITableViewCellStyleSubtitle reuseIdentifier:@"cmp"];
    cell.backgroundColor = [UIColor colorWithRed:.082 green:.098 blue:.176 alpha:1];
    cell.textLabel.text = CMText(track[@"title"]);
    cell.detailTextLabel.text = CMCaption(track);
    cell.detailTextLabel.textColor = UIColor.secondaryLabelColor;
    cell.detailTextLabel.numberOfLines = 2;
    return cell;
}
- (void)tableView:(UITableView *)table didSelectRowAtIndexPath:(NSIndexPath *)ip {
    NSString *identifier = _matches[ip.row][@"id"];
    self.navigationItem.searchController.active = NO;
    if (_pick) _pick(identifier);
    [self.navigationController popViewControllerAnimated:YES];
}
@end

@interface SXCompareScreen : UITableViewController
@property(nonatomic, strong) UISegmentedControl *mode;
@property(nonatomic, copy) NSDictionary *left, *right;
@property(nonatomic, copy) NSArray *weights, *fields;
@property(nonatomic, copy) NSString *manual;
@property(nonatomic, strong) NSTimer *timer;
- (void)refresh;
@end

@implementation SXCompareScreen
- (void)viewDidLoad {
    [super viewDidLoad];
    self.tableView.backgroundColor = CMNight();
    self.navigationItem.rightBarButtonItem = [[UIBarButtonItem alloc] initWithBarButtonSystemItem:UIBarButtonSystemItemDone
        target:self action:@selector(close)];
    self.mode = [[UISegmentedControl alloc] initWithItems:@[@"Comparar",@"Ficha A",@"Ficha B"]];
    self.mode.selectedSegmentIndex = 0;
    self.mode.accessibilityLabel = @"Vista de canciones";
    [self.mode addTarget:self action:@selector(reload) forControlEvents:UIControlEventValueChanged];
    self.navigationItem.titleView = self.mode;
}
- (void)viewWillAppear:(BOOL)animated {
    [super viewWillAppear:animated];
    [self refresh];
    __weak SXCompareScreen *weak = self;
    [_timer invalidate];
    self.timer = [NSTimer scheduledTimerWithTimeInterval:1 repeats:YES block:^(NSTimer *t) {
        SXCompareScreen *screen = weak;
        if (!screen) { [t invalidate]; return; }
        if (![screen.left[@"id"] isEqual:SXTrack()[@"id"]]) [screen refresh];
    }];
}
- (void)viewDidDisappear:(BOOL)animated {
    [super viewDidDisappear:animated];
    [_timer invalidate];
}
- (void)close { [self.navigationController dismissViewControllerAnimated:YES completion:nil]; }
- (void)reload {
    self.fields = self.mode.selectedSegmentIndex ? CMInfo(self.mode.selectedSegmentIndex == 1 ? _left : _right) : nil;
    [self.tableView reloadData];
    [self.tableView setContentOffset:CGPointMake(0,-self.tableView.adjustedContentInset.top) animated:NO];
}
- (void)refresh {
    self.left = SXTrack();
    self.weights = SXWeights();
    if ([self.left[@"id"] isEqual:self.manual]) self.manual = nil;
    id pair = self.manual ? SXCall(@"compare",self.manual) : nil;
    if (![pair isKindOfClass:NSDictionary.class] || !CMText(pair[@"id"]).length) {
        self.manual = nil;
        pair = CMHighest(SXNeighbors(),self.left[@"id"]);
    }
    self.right = pair;
    [self.mode setEnabled:pair != nil forSegmentAtIndex:2];
    if (!pair && self.mode.selectedSegmentIndex == 2) self.mode.selectedSegmentIndex = 0;
    [self reload];
}
- (NSInteger)numberOfSectionsInTableView:(UITableView *)table { return 4; }
- (NSInteger)tableView:(UITableView *)table numberOfRowsInSection:(NSInteger)section {
    if (section == 0) return _mode.selectedSegmentIndex == 0 && _right ? 2 : 1;
    if (section == 1) return 2;
    if (section == 2) return _mode.selectedSegmentIndex ? _fields.count : (_right ? 9 : 1);
    return _mode.selectedSegmentIndex == 1 || !_right ? 2 : 3;
}
- (NSString *)tableView:(UITableView *)table titleForHeaderInSection:(NSInteger)section {
    if (section == 0) return _mode.selectedSegmentIndex ? @"Ficha de la canción" : @"Toca una canción para consultar su ficha";
    if (section == 1) return @"Comparar con la pista actual";
    if (section == 2) return _mode.selectedSegmentIndex ? @"Datos disponibles" : @"Afinidad musical";
    return _mode.selectedSegmentIndex == 1 || !_right ? @"Acciones de A" : @"Acciones de B";
}
- (NSString *)tableView:(UITableView *)table titleForFooterInSection:(NSInteger)section {
    if (section == 2 && !_mode.selectedSegmentIndex && _right)
        return @"El peso de cada criterio se ajusta en Conexiones. Los criterios sin datos se excluyen del promedio. La marca indica si se cumple la condición de coincidencia.";
    return nil;
}
- (UITableViewCell *)tableView:(UITableView *)table cellForRowAtIndexPath:(NSIndexPath *)ip {
    UITableViewCell *cell = CMCell();
    NSInteger row = ip.row;
    BOOL isCard = _mode.selectedSegmentIndex != 0;
    if (ip.section == 0) {
        BOOL second = isCard ? _mode.selectedSegmentIndex == 2 : row == 1;
        NSDictionary *song = second ? _right : _left;
        cell.textLabel.text = [NSString stringWithFormat:@"%@  ·  %@",second?@"B":@"A",CMText(song[@"title"])];
        cell.detailTextLabel.text = CMCaption(song);
        cell.accessoryType = isCard ? UITableViewCellAccessoryNone : UITableViewCellAccessoryDisclosureIndicator;
        cell.imageView.image = [UIImage systemImageNamed:@"music.note"];
        NSString *cover = CMText(song[@"cover"]);
        if (cover.length && ![SXCall(@"options",nil)[@"offline"] boolValue]) {
            __weak UITableViewCell *weak = cell;
            SXOrbitArt(cover, ^(UIImage *image) {
                if (!image || !weak) return;
                UIGraphicsImageRenderer *renderer = [[UIGraphicsImageRenderer alloc] initWithSize:CGSizeMake(48,48)];
                weak.imageView.image = [renderer imageWithActions:^(UIGraphicsImageRendererContext *context) {
                    [image drawInRect:CGRectMake(0,0,48,48)];
                }];
                weak.imageView.layer.cornerRadius = 9;
                weak.imageView.clipsToBounds = YES;
                [weak setNeedsLayout];
            });
        }
    } else if (ip.section == 1) {
        cell.textLabel.text = row ? @"Elegir otra canción" : @"Mayor afinidad";
        cell.textLabel.textColor = CMMint();
        cell.accessoryType = row ? UITableViewCellAccessoryDisclosureIndicator :
            (_manual || !_right ? UITableViewCellAccessoryNone : UITableViewCellAccessoryCheckmark);
        cell.imageView.image = [UIImage systemImageNamed:row ? @"magnifyingglass" : @"sparkles"];
    } else if (ip.section == 2) {
        cell.selectionStyle = UITableViewCellSelectionStyleNone;
        if (isCard) {
            cell.textLabel.text = _fields[row][0];
            cell.detailTextLabel.text = _fields[row][1];
        } else if (!_right) {
            cell.textLabel.text = @"Sin coincidencias en la órbita";
            cell.detailTextLabel.text = @"Elige otra canción para consultar los criterios disponibles.";
        } else if (row == 0) {
            BOOL measured = NO;
            NSArray *values = CMArray(_right[@"values"]);
            for (NSUInteger n=0; n<8; n++)
                if ([CMAt(values,n) isKindOfClass:NSNumber.class] && CMNumber(CMAt(_weights,n))>0) measured = YES;
            NSString *result = CMNumber(_right[@"star"]) ? @"Destacada" :
                (CMNumber(_right[@"linked"]) ? @"Conexión musical" : @"Sin vínculo");
            cell.textLabel.text = measured ? [NSString stringWithFormat:@"%@  ·  %@", CMPercent(_right[@"score"]), result] : @"Faltan datos para puntuar";
            cell.textLabel.textColor = CMMint();
            cell.textLabel.font = [UIFont preferredFontForTextStyle:UIFontTextStyleTitle2];
            cell.detailTextLabel.text = CMJoin(CMArray(_right[@"shared"]));
        } else {
            NSUInteger i = row-1;
            id value = CMAt(CMArray(_right[@"values"]),i);
            BOOL match = CMNumber(CMAt(CMArray(_right[@"criteria"]),i)) != 0;
            cell.textLabel.text = @[@"Estilo e instrumentos",@"Género",@"Ritmo y tempo",@"Letra",@"Época",
                @"Secuencia de acordes",@"Progresión armónica",@"Estructura"][i];
            double weight = CMNumber(CMAt(_weights,i));
            cell.detailTextLabel.text = [NSString stringWithFormat:@"%@  ·  Peso %.0f",CMPercent(value),weight];
            if (match) cell.accessoryType = UITableViewCellAccessoryCheckmark;
            if (weight == 0) cell.textLabel.textColor = UIColor.secondaryLabelColor;
        }
    } else {
        NSDictionary *song = _mode.selectedSegmentIndex == 1 || !_right ? _left : _right;
        cell.textLabel.text = row == 0 ? (CMNumber(song[@"saved"]) ? @"Quitar de Guardados" : @"Guardar canción") :
            (row == 1 ? @"Añadir a la cola" : @"Escuchar en el mapa");
        cell.imageView.image = [UIImage systemImageNamed:@[@"bookmark",@"text.badge.plus",@"play.circle"][row]];
        cell.textLabel.textColor = CMMint();
    }
    return cell;
}
- (void)tableView:(UITableView *)table didSelectRowAtIndexPath:(NSIndexPath *)ip {
    [table deselectRowAtIndexPath:ip animated:YES];
    if (ip.section == 0 && !_mode.selectedSegmentIndex) {
        _mode.selectedSegmentIndex = ip.row+1;
        [self reload];
    } else if (ip.section == 1 && ip.row == 0) {
        self.manual = nil;
        self.mode.selectedSegmentIndex = 0;
        [self refresh];
    } else if (ip.section == 1) {
        SXComparePicker *picker = [[SXComparePicker alloc] initWithStyle:UITableViewStyleInsetGrouped];
        picker.exclude = _left[@"id"];
        __weak SXCompareScreen *weak = self;
        picker.pick = ^(NSString *key) {
            weak.manual = key;
            weak.mode.selectedSegmentIndex = 0;
        };
        [self.navigationController pushViewController:picker animated:YES];
    } else if (ip.section == 3) {
        NSDictionary *song = _mode.selectedSegmentIndex == 1 || !_right ? _left : _right;
        NSString *key = song[@"id"];
        if (!key.length) return;
        if (ip.row == 0) {
            SXSave(key,!CMNumber(song[@"saved"]));
            [self refresh];
        } else if (ip.row == 1) {
            BOOL added = [SXCall(@"queueAdd",key) boolValue];
            UIAlertController *notice = [UIAlertController alertControllerWithTitle:added ? @"Añadida a la cola" : @"No se pudo guardar la cola"
                message:song[@"title"] preferredStyle:UIAlertControllerStyleAlert];
            [notice addAction:[UIAlertAction actionWithTitle:@"Aceptar" style:UIAlertActionStyleDefault handler:nil]];
            [self presentViewController:notice animated:YES completion:nil];
        } else [self.navigationController dismissViewControllerAnimated:YES completion:^{ SXSelect(key); }];
    }
}
@end

void SXShowCompare(UIViewController *host) {
    if (!host || host.presentedViewController) return;
    SXCompareScreen *screen = [[SXCompareScreen alloc] initWithStyle:UITableViewStyleInsetGrouped];
    UINavigationController *nav = [[UINavigationController alloc] initWithRootViewController:screen];
    nav.overrideUserInterfaceStyle = UIUserInterfaceStyleDark;
    nav.modalPresentationStyle = UIModalPresentationFormSheet;
    nav.preferredContentSize = CGSizeMake(600,780);
    nav.view.tintColor = CMMint();
    nav.sheetPresentationController.prefersGrabberVisible = YES;
    [host presentViewController:nav animated:YES completion:nil];
}
