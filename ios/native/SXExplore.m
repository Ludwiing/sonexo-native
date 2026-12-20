// Local catalogue, user-initiated discovery and text playlist import.
#import "SXBridge.h"
#import <UniformTypeIdentifiers/UniformTypeIdentifiers.h>

static NSString *SXEText(id s, NSUInteger max) {
    if (![s isKindOfClass:NSString.class]) return @"";
    NSString *v = [s stringByTrimmingCharactersInSet:NSCharacterSet.whitespaceAndNewlineCharacterSet];
    if (v.length > max || [v rangeOfCharacterFromSet:NSCharacterSet.controlCharacterSet].location != NSNotFound ||
        [v containsString:@"://"] || [v hasPrefix:@"//"]) return @"";
    return v;
}
static NSString *SXENormal(NSString *s) {
    return [[s stringByFoldingWithOptions:NSDiacriticInsensitiveSearch | NSWidthInsensitiveSearch
                                   locale:[NSLocale localeWithLocaleIdentifier:@"es"]] lowercaseString];
}
static BOOL SXEMatch(NSString *s, NSString *pattern) {
    return [s isKindOfClass:NSString.class] && s.length && [s rangeOfString:pattern options:NSRegularExpressionSearch].length == s.length;
}
static NSArray *SXEKey(NSDictionary *song) {
    return @[SXENormal(song[@"artist"] ?: @""), SXENormal(song[@"title"] ?: @""), SXENormal(song[@"album"] ?: @"")];
}
static NSDictionary *SXELabels(id artist, id title, id album) {
    NSString *a = SXEText(artist,160), *t = SXEText(title,200), *b = SXEText(album,180);
    if (!a.length || !t.length) return nil;
    return @{@"artist":a, @"title":t, @"album":b};
}
static NSDictionary *SXEApple(id row) {
    if (![row isKindOfClass:NSDictionary.class] || ![row[@"kind"] isEqual:@"song"]) return nil;
    NSMutableDictionary *song = [SXELabels(row[@"artistName"],row[@"trackName"],row[@"collectionName"]) mutableCopy];
    NSString *track = [row[@"trackId"] description], *album = [row[@"collectionId"] description];
    if (!song || !SXEMatch(track,@"^[1-9][0-9]{0,14}$") || !SXEMatch(album,@"^[1-9][0-9]{0,14}$")) return nil;
    song[@"apple"] = @(track.longLongValue);
    song[@"album_id"] = album;
    NSString *date = SXEText(row[@"releaseDate"], 48);
    if (date.length > 4 && [date characterAtIndex:4] == '-') {
        NSInteger y = [[date substringToIndex:4] integerValue];
        if (y > 0 && y < 2200) song[@"year"] = @(y);
    }
    NSInteger number = [[row[@"trackNumber"] description] integerValue];
    NSInteger milliseconds = [[row[@"trackTimeMillis"] description] integerValue];
    if (number > 0 && number < 10000) song[@"number"] = @(number);
    if (milliseconds > 0 && milliseconds < 86400000) song[@"duration"] = @(milliseconds / 1000);
    NSString *genre = SXEText(row[@"primaryGenreName"],60);
    if (genre.length) song[@"genres"] = @[genre];
    NSString *art = row[@"artworkUrl100"];
    if ([art isKindOfClass:NSString.class] && art.length <= 328 &&
        SXEMatch(art,@"^https://is[0-9]+[a-z-]*\\.mzstatic\\.com/image/thumb/[A-Za-z0-9._/%-]+$") && ![art containsString:@".."]) {
        song[@"cover"] = [art stringByReplacingOccurrencesOfString:@"/100x100bb." withString:@"/300x300bb."];
    }
    return song;
}
static NSArray *SXEPublicList(NSString *text) {
    if (!text.length || text.length > 2048) return nil;
    NSURLComponents *url = [NSURLComponents componentsWithString:text];
    if (![url.scheme.lowercaseString isEqual:@"https"] || url.port || url.user || url.password ||
        ![@[@"youtube.com",@"www.youtube.com",@"music.youtube.com",@"m.youtube.com",@"youtu.be"] containsObject:url.host.lowercaseString]) return nil;
    NSString *list = nil, *seed = nil;
    for (NSURLQueryItem *item in url.queryItems) {
        if ([item.name isEqual:@"list"]) {
            if (list || !SXEMatch(item.value,@"^[a-zA-Z0-9_-]{2,128}$")) return nil;
            list = item.value;
        }
        if ([item.name isEqual:@"v"]) {
            if (seed || !SXEMatch(item.value,@"^[a-zA-Z0-9_-]{11}$")) return nil;
            seed = item.value;
        }
    }
    if (!list) return nil;
    NSMutableArray *args = [NSMutableArray arrayWithObject:[NSURLQueryItem queryItemWithName:@"playlist" value:list]];
    if ([list hasPrefix:@"RD"] && seed) [args addObject:[NSURLQueryItem queryItemWithName:@"seed" value:seed]];
    return args;
}
static NSDictionary *SXEVideo(id row) {
    if (![row isKindOfClass:NSDictionary.class] || !SXEMatch(row[@"id"],@"^[A-Za-z0-9_-]{11}$")) return nil;
    NSString *title = SXEText(row[@"title"], 320), *artist = SXEText(row[@"channel"], 160);
    if (!artist.length || !title.length || [@[@"private video",@"deleted video"] containsObject:title.lowercaseString]) return nil;
    title = [[title stringByReplacingOccurrencesOfString:@" – " withString:@" - "] stringByReplacingOccurrencesOfString:@" — " withString:@" - "];
    NSRange dash = [title rangeOfString:@" - "];
    if (dash.location != NSNotFound) {
        artist = [title substringToIndex:dash.location];
        title = [title substringFromIndex:NSMaxRange(dash)];
    } else if ([artist hasSuffix:@" - Topic"]) artist = [artist substringToIndex:artist.length-8];
    NSMutableDictionary *song = [SXELabels(artist,title,nil) mutableCopy];
    song[@"youtube"] = row[@"id"];
    return song;
}
static NSArray *SXEChart(NSDictionary *json) {
    NSArray *rows = json[@"tracks"];
    NSString *date = json[@"date"];
    if (![rows isKindOfClass:NSArray.class] || rows.count != 50 || !SXEMatch(date,@"^[0-9]{4}-[0-9]{2}-[0-9]{2}$")) return nil;
    NSMutableArray *out = [NSMutableArray array];
    for (id row in rows) {
        if (![row isKindOfClass:NSDictionary.class] || ![row[@"rank"] isEqual:@(out.count+1)]) return nil;
        NSMutableDictionary *song = [SXELabels(row[@"artist"],row[@"title"],nil) mutableCopy];
        if (!song) return nil;
        song[@"rank"] = row[@"rank"];
        if (SXEMatch(row[@"spotifyTrack"],@"^[A-Za-z0-9]{22}$")) song[@"spotify"] = row[@"spotifyTrack"];
        [out addObject:song];
    }
    return out;
}

// CSV supports escaped double quotes, comma, semicolon and tab. An invalid row
// invalidates the draft. M3U paths and network URLs are never read or followed.
static NSArray *SXECSV(NSString *line, unichar separator) {
    NSMutableArray *fields = [NSMutableArray array];
    NSMutableString *cell = [NSMutableString string];
    BOOL quoted = NO;
    for (NSUInteger i=0;i<line.length;i++) {
        unichar c = [line characterAtIndex:i];
        if (c == '"') {
            if (quoted && i+1 < line.length && [line characterAtIndex:i+1] == '"') { [cell appendString:@"\""]; i++; }
            else quoted = !quoted;
        } else if (c == separator && !quoted) {
            [fields addObject:[cell copy]];
            if (fields.count > 64) return nil;
            [cell setString:@""];
        } else [cell appendFormat:@"%C",c];
    }
    if (quoted) return nil;
    [fields addObject:[cell copy]];
    return fields;
}
static NSArray *SXEParse(NSString *text, NSString *ext) {
    if (!text.length || text.length > 2*1024*1024) return nil;
    if ([text hasPrefix:@"\uFEFF"]) text = [text substringFromIndex:1];
    BOOL m3u = [text hasPrefix:@"#EXTM3U"] || [ext hasPrefix:@"m3u"];
    BOOL csv = [ext isEqual:@"csv"] || [ext isEqual:@"tsv"];
    NSUInteger artist = 0, title = 1, album = 2;
    NSMutableArray *items = [NSMutableArray array];
    NSMutableSet *keys = [NSMutableSet set];
    unichar delimiter = 0;
    for (NSString *raw in [text componentsSeparatedByCharactersInSet:NSCharacterSet.newlineCharacterSet]) {
        @autoreleasepool {
            NSString *line = [raw stringByTrimmingCharactersInSet:NSCharacterSet.whitespaceCharacterSet];
            if (!line.length) continue;
            if (line.length > 4096) return nil;
            if (m3u) {
                if (![line hasPrefix:@"#EXTINF:"]) continue;
                NSRange comma = [line rangeOfString:@","];
                if (comma.location == NSNotFound) return nil;
                line = [line substringFromIndex:NSMaxRange(comma)];
            } else if ([line hasPrefix:@"#"]) continue;
            NSDictionary *song = nil;
            if (csv || delimiter || [line containsString:@"\t"]) {
                if (!delimiter) {
                    delimiter = [line containsString:@"\t"] ? '\t' : ([line containsString:@";"] ? ';' : ',');
                    NSArray *header = SXECSV(line,delimiter);
                    NSUInteger ai = NSNotFound, ti = NSNotFound, bi = NSNotFound;
                    for (NSUInteger i=0;i<header.count;i++) {
                        NSString *name = SXENormal(SXEText(header[i],60));
                        if ([@[@"artist",@"artist name(s)",@"artist name",@"artists",@"artista"] containsObject:name]) ai=i;
                        if ([@[@"title",@"track",@"track name",@"titulo",@"cancion"] containsObject:name]) ti=i;
                        if ([@[@"album",@"album name"] containsObject:name]) bi=i;
                    }
                    if (ai!=NSNotFound && ti!=NSNotFound) { artist=ai;title=ti;album=bi;continue; }
                }
                NSArray *row = SXECSV(line,delimiter);
                if (row.count <= MAX(artist,title)) return nil;
                song = SXELabels(row[artist],row[title],row.count > album ? row[album] : nil);
            } else {
                NSRange dash = [line rangeOfString:@" - "];
                if (dash.location == NSNotFound) return nil;
                song = SXELabels([line substringToIndex:dash.location],[line substringFromIndex:NSMaxRange(dash)],nil);
            }
            if (!song) return nil;
            NSArray *key = SXEKey(song);
            if ([keys containsObject:key]) continue;
            [keys addObject:key];
            [items addObject:song];
            if (items.count > 5000) return nil;
        }
    }
    return items.count ? items : nil;
}

static NSString *SXEIdentifier(NSDictionary *song) {
    if ([song[@"id"] length]) return song[@"id"];
    NSArray *key = SXEKey(song);
    NSString *candidate = nil;
    for (NSDictionary *t in SXTracks()) {
        NSArray *other = SXEKey(t);
        if ([t[@"local"] boolValue]) continue;
        if ([key isEqual:other]) return t[@"id"];
        if ([key[0] isEqual:other[0]] && [key[1] isEqual:other[1]] &&
            (![[t[@"album_id"] description] longLongValue] ||
             [[song[@"album_id"] description] isEqual:[t[@"album_id"] description]])) candidate=t[@"id"];
        if (![key[2] length] && [key[0] isEqual:other[0]] && [key[1] isEqual:other[1]]) candidate = t[@"id"];
    }
    return candidate;
}

@interface SXEFetch : NSObject <NSURLSessionDataDelegate>
@property(nonatomic,strong) NSMutableData *body;
@property(nonatomic,copy) void (^done)(NSDictionary *json, NSInteger status);
@end
@implementation SXEFetch
- (void)URLSession:(NSURLSession *)session task:(NSURLSessionTask *)task willPerformHTTPRedirection:(NSHTTPURLResponse *)response newRequest:(NSURLRequest *)request completionHandler:(void (^)(NSURLRequest *))completionHandler {
    completionHandler(nil);
}
- (void)URLSession:(NSURLSession *)session dataTask:(NSURLSessionDataTask *)task didReceiveData:(NSData *)data {
    if (self.body.length + data.length > 3*1024*1024) {self.body = nil; [task cancel];}
    else [self.body appendData:data];
}
- (void)URLSession:(NSURLSession *)session task:(NSURLSessionTask *)task didCompleteWithError:(NSError *)error {
    NSInteger status = error ? 0 : [(NSHTTPURLResponse *)task.response statusCode];
    id result = self.body.length && status == 200 ? [NSJSONSerialization JSONObjectWithData:self.body options:0 error:NULL] : nil;
    [session finishTasksAndInvalidate];
    dispatch_async(dispatch_get_main_queue(), ^{
        if (self.done) self.done([result isKindOfClass:NSDictionary.class] ? result : nil,status);
        self.done = nil;
    });
}
@end

@interface SXEEditor : UIViewController
@property(nonatomic,strong) UITextView *text;
@property(nonatomic,copy) void (^submit)(NSString *);
@end
@implementation SXEEditor
- (void)viewDidLoad {
    [super viewDidLoad];
    self.title = @"Pegar lista";
    self.view.backgroundColor = UIColor.systemGroupedBackgroundColor;
    self.navigationItem.rightBarButtonItem = [[UIBarButtonItem alloc] initWithTitle:@"Revisar" style:UIBarButtonItemStyleDone target:self action:@selector(review)];
    self.text = [UITextView new];
    self.text.font = [UIFont preferredFontForTextStyle:UIFontTextStyleBody];
    self.text.backgroundColor = UIColor.secondarySystemGroupedBackgroundColor;
    self.text.translatesAutoresizingMaskIntoConstraints = NO;
    self.text.autocorrectionType = UITextAutocorrectionTypeNo;
    self.text.smartDashesType = UITextSmartDashesTypeNo;
    self.text.layer.cornerRadius = 14;
    self.text.textContainerInset = UIEdgeInsetsMake(14,12,14,12);
    self.text.accessibilityLabel = @"Lista de canciones";
    UILabel *hint = [UILabel new];
    hint.numberOfLines = 0;
    hint.font = [UIFont preferredFontForTextStyle:UIFontTextStyleSubheadline];
    hint.textColor = UIColor.secondaryLabelColor;
    hint.text = @"Una canción por línea, en formato Artista - Título. También puedes pegar el enlace público de una lista de YouTube.";
    hint.translatesAutoresizingMaskIntoConstraints = NO;
    [self.view addSubview:hint]; [self.view addSubview:self.text];
    UILayoutGuide *guide = self.view.safeAreaLayoutGuide;
    [NSLayoutConstraint activateConstraints:@[
        [hint.topAnchor constraintEqualToAnchor:guide.topAnchor constant:14],
        [hint.leadingAnchor constraintEqualToAnchor:guide.leadingAnchor constant:18],
        [hint.trailingAnchor constraintEqualToAnchor:guide.trailingAnchor constant:-18],
        [self.text.topAnchor constraintEqualToAnchor:hint.bottomAnchor constant:12],
        [self.text.leadingAnchor constraintEqualToAnchor:hint.leadingAnchor],
        [self.text.trailingAnchor constraintEqualToAnchor:hint.trailingAnchor],
        [self.text.bottomAnchor constraintEqualToAnchor:self.view.keyboardLayoutGuide.topAnchor constant:-10]
    ]];
}
- (void)viewDidAppear:(BOOL)animated { [super viewDidAppear:animated]; [self.text becomeFirstResponder]; }
- (void)review {
    NSString *s = [self.text.text stringByTrimmingCharactersInSet:NSCharacterSet.whitespaceAndNewlineCharacterSet];
    [self.text resignFirstResponder];
    [self.navigationController popViewControllerAnimated:NO];
    if (self.submit) self.submit(s);
}
@end

@interface SXExplorer : UITableViewController <UISearchBarDelegate,UIDocumentPickerDelegate>
@property(nonatomic,strong) NSArray<NSDictionary *> *base;
@property(nonatomic,strong) NSArray<NSDictionary *> *rows;
@property(nonatomic,strong) NSDictionary<NSString *,NSArray *> *groups;
@property(nonatomic,strong) NSArray<NSString *> *keys;
@property(nonatomic,strong) UISegmentedControl *mode;
@property(nonatomic,strong) UISearchBar *search;
@property(nonatomic,strong) NSDate *lastApple;
@property(nonatomic,strong) NSURLSessionDataTask *task;
@property(nonatomic,copy) NSString *caption;
@property(nonatomic,copy) NSString *listName;
@property(nonatomic) BOOL detail;
@property(nonatomic) BOOL showRank;
@end
@implementation SXExplorer
- (void)viewDidLoad {
    [super viewDidLoad];
    self.navigationItem.rightBarButtonItem = [[UIBarButtonItem alloc] initWithBarButtonSystemItem:UIBarButtonSystemItemDone target:self action:@selector(close)];
    self.tableView.keyboardDismissMode = UIScrollViewKeyboardDismissModeOnDrag;
    self.tableView.rowHeight = UITableViewAutomaticDimension;
    self.tableView.estimatedRowHeight = 65;
    self.tableView.backgroundColor = [UIColor colorWithRed:.035 green:.043 blue:.092 alpha:1];
    self.search = [UISearchBar new]; self.search.delegate = self;
    self.search.searchBarStyle = UISearchBarStyleMinimal;
    self.search.placeholder = self.detail ? @"Filtrar canciones" : @"Título, artista, álbum o género";
    self.mode = [[UISegmentedControl alloc] initWithItems:@[@"Canciones",@"Artistas",@"Álbumes",@"Géneros"]];
    self.mode.selectedSegmentIndex = 0;
    self.mode.apportionsSegmentWidthsByContent = YES;
    [self.mode addTarget:self action:@selector(filter) forControlEvents:UIControlEventValueChanged];
    self.mode.hidden = self.detail;
    if (!self.detail) { self.title = @"Explorar"; self.base = SXTracks(); }
    NSArray *buttons = self.detail ?
        @[[self bar:@"Crear lista" action:@selector(saveList)], [self gap], [self bar:@"Guardar todo" action:@selector(favoriteAll)]] :
        @[[self bar:@"iTunes" action:@selector(apple)], [self gap], [self bar:@"Top 50" action:@selector(chart)], [self gap], [self bar:@"Importar" action:@selector(importMenu)]];
    self.toolbarItems = buttons;
    [self.navigationController setToolbarHidden:NO animated:NO];
    [self filter];
}
- (UIBarButtonItem *)bar:(NSString *)title action:(SEL)action {
    return [[UIBarButtonItem alloc] initWithTitle:title style:UIBarButtonItemStylePlain target:self action:action];
}
- (UIBarButtonItem *)gap {
    return [[UIBarButtonItem alloc] initWithBarButtonSystemItem:UIBarButtonSystemItemFlexibleSpace target:nil action:nil];
}
- (void)viewWillAppear:(BOOL)animated {
    [super viewWillAppear:animated];
    [self.navigationController setToolbarHidden:NO animated:NO];
    if (!self.detail) { self.base = SXTracks(); [self filter]; }
}
- (void)viewDidLayoutSubviews {
    [super viewDidLayoutSubviews];
    CGFloat width = CGRectGetWidth(self.tableView.bounds), height = self.detail ? 58 : 100;
    UIView *header = self.tableView.tableHeaderView;
    if (!header || header.bounds.size.width != width || header.bounds.size.height != height) {
        header = [[UIView alloc] initWithFrame:CGRectMake(0,0,width,height)];
        [header addSubview:self.search]; [header addSubview:self.mode];
        self.tableView.tableHeaderView = header;
    }
    self.search.frame = CGRectMake(8,0,width-16,54);
    self.mode.frame = CGRectMake(16,55,width-32,34);
}
- (void)close {
    [self.task cancel]; self.task = nil;
    [self.navigationController dismissViewControllerAnimated:YES completion:nil];
}
- (void)notice:(NSString *)message {
    if (!self.view.window || self.presentedViewController) return;
    UIAlertController *a = [UIAlertController alertControllerWithTitle:@"Explorar" message:message preferredStyle:UIAlertControllerStyleAlert];
    [a addAction:[UIAlertAction actionWithTitle:@"Aceptar" style:UIAlertActionStyleDefault handler:nil]];
    [self presentViewController:a animated:YES completion:nil];
}
- (void)showTracks:(NSArray *)tracks title:(NSString *)title subtitle:(NSString *)caption ranked:(BOOL)ranked {
    if (!tracks.count) { [self notice:@"No se encontraron canciones."]; return; }
    SXExplorer *controller = [[SXExplorer alloc] initWithStyle:UITableViewStyleInsetGrouped];
    controller.title = title;
    controller.listName = title;
    controller.caption = caption;
    controller.base = tracks;
    controller.detail = YES;
    controller.showRank = ranked;
    [self.navigationController pushViewController:controller animated:YES];
}
- (void)searchBar:(UISearchBar *)searchBar textDidChange:(NSString *)searchText { [self filter]; }
- (void)searchBarSearchButtonClicked:(UISearchBar *)searchBar { [searchBar resignFirstResponder]; [self filter]; }
- (void)filter {
    NSInteger mode = self.mode.selectedSegmentIndex;
    NSString *query = [self.search.text stringByTrimmingCharactersInSet:NSCharacterSet.whitespaceAndNewlineCharacterSet];
    NSMutableDictionary *groups = [NSMutableDictionary dictionary];
    NSMutableArray *rows = [NSMutableArray array];
    for (NSDictionary *track in self.base) {
        NSArray *genres = [track[@"genres"] isKindOfClass:NSArray.class] ? track[@"genres"] : @[];
        NSString *artist = track[@"artist"] ?: @"", *album = track[@"album"] ?: @"";
        if (!mode) {
            if (!query.length || [track[@"title"] localizedStandardContainsString:query] ||
                [artist localizedStandardContainsString:query] || [album localizedStandardContainsString:query] ||
                [[genres componentsJoinedByString:@" "] localizedStandardContainsString:query]) [rows addObject:track];
            continue;
        }
        NSArray *labels = mode == 1 ? @[artist] : (mode == 2 ? @[album.length ? [NSString stringWithFormat:@"%@  ·  %@",album,artist] : @""] : genres);
        for (NSString *name in labels) {
            if (!name.length || (query.length && ![name localizedStandardContainsString:query])) continue;
            if (!groups[name]) groups[name] = [NSMutableArray array];
            [groups[name] addObject:track];
        }
    }
    self.groups = groups;
    self.keys = [groups.allKeys sortedArrayUsingSelector:@selector(localizedStandardCompare:)];
    self.rows = rows;
    [self.tableView reloadData];
}
- (NSInteger)tableView:(UITableView *)table numberOfRowsInSection:(NSInteger)section {
    return self.mode.selectedSegmentIndex ? self.keys.count : self.rows.count;
}
- (NSString *)tableView:(UITableView *)table titleForHeaderInSection:(NSInteger)section {
    NSUInteger n = self.mode.selectedSegmentIndex ? self.keys.count : self.rows.count;
    if (self.task) return @"Buscando…";
    if (!n) return self.detail ? @"Sin coincidencias" : @"Sin coincidencias locales. Pulsa iTunes para buscar en Apple.";
    return [NSString stringWithFormat:@"%@  ·  %lu", self.caption ?: [self.mode titleForSegmentAtIndex:self.mode.selectedSegmentIndex], (unsigned long)n];
}
- (UITableViewCell *)tableView:(UITableView *)table cellForRowAtIndexPath:(NSIndexPath *)path {
    UITableViewCell *cell = [table dequeueReusableCellWithIdentifier:@"track"];
    if (!cell) cell = [[UITableViewCell alloc] initWithStyle:UITableViewCellStyleSubtitle reuseIdentifier:@"track"];
    UIListContentConfiguration *content = [UIListContentConfiguration subtitleCellConfiguration];
    content.textProperties.numberOfLines = 2;
    content.secondaryTextProperties.color = UIColor.secondaryLabelColor;
    content.secondaryTextProperties.numberOfLines = 2;
    if (self.mode.selectedSegmentIndex) {
        NSString *name = self.keys[path.row];
        content.text = name;
        content.secondaryText = [NSString stringWithFormat:@"%lu canciones", (unsigned long)self.groups[name].count];
        content.image = [UIImage systemImageNamed:@[@"music.note",@"music.mic",@"square.stack",@"guitars"][self.mode.selectedSegmentIndex]];
        cell.accessoryType = UITableViewCellAccessoryDisclosureIndicator;
    } else {
        NSDictionary *song = self.rows[path.row];
        content.text = self.showRank ? [NSString stringWithFormat:@"%@   %@", song[@"rank"],song[@"title"]] : song[@"title"];
        NSString *album = song[@"album"];
        content.secondaryText = album.length ? [NSString stringWithFormat:@"%@ · %@",song[@"artist"],album] : song[@"artist"];
        content.image = [UIImage systemImageNamed:@"music.note"];
        cell.accessoryType = UITableViewCellAccessoryDetailButton;
    }
    cell.contentConfiguration = content;
    return cell;
}
- (void)tableView:(UITableView *)table didSelectRowAtIndexPath:(NSIndexPath *)path {
    [table deselectRowAtIndexPath:path animated:YES];
    [self.search resignFirstResponder];
    if (self.mode.selectedSegmentIndex) {
        NSString *name = self.keys[path.row];
        [self showTracks:self.groups[name] title:name subtitle:@"Canciones del catálogo" ranked:NO];
    } else [self play:self.rows[path.row]];
}
- (void)play:(NSDictionary *)song {
    if (![song[@"id"] length] && SXImportTracks(@[song]) <= 0) { [self notice:@"No se pudo añadir esta canción."]; return; }
    NSString *trackID = SXEIdentifier(song);
    if (!trackID.length) { [self notice:@"Esta pista aún no está disponible."]; return; }
    [self.navigationController dismissViewControllerAnimated:YES completion:^{ SXSelect(trackID); }];
}
- (void)tableView:(UITableView *)table accessoryButtonTappedForRowWithIndexPath:(NSIndexPath *)path {
    NSDictionary *song = self.rows[path.row];
    NSString *g = [song[@"genres"] isKindOfClass:NSArray.class] ? [song[@"genres"] componentsJoinedByString:@" · "] : @"";
    NSString *detail = [NSString stringWithFormat:@"%@\n%@\n%@",song[@"artist"],song[@"album"] ?: @"",g];
    UIAlertController *a = [UIAlertController alertControllerWithTitle:song[@"title"] message:detail preferredStyle:UIAlertControllerStyleActionSheet];
    [a addAction:[UIAlertAction actionWithTitle:@"Reproducir" style:UIAlertActionStyleDefault handler:^(UIAlertAction *action){ [self play:song]; }]];
    [a addAction:[UIAlertAction actionWithTitle:@"Añadir a Guardados" style:UIAlertActionStyleDefault handler:^(UIAlertAction *action){
        if ([song[@"id"] length]) SXSave(song[@"id"],YES);
        else if (SXImportSaved(@[song]) <= 0) [self notice:@"No se pudo guardar esta pista."];
    }]];
    [a addAction:[UIAlertAction actionWithTitle:@"Añadir a la cola" style:UIAlertActionStyleDefault handler:^(UIAlertAction *action){
        if (![song[@"id"] length] && SXImportTracks(@[song]) <= 0) {
            [self notice:@"No se pudo importar esta canción."]; return;
        }
        NSString *trackID = SXEIdentifier(song);
        if (!trackID.length || ![SXCall(@"queueAdd",trackID) boolValue]) [self notice:@"No se pudo añadir a la cola."];
    }]];
    NSString *album = [song[@"album_id"] description], *track = [song[@"apple"] description];
    if (SXEMatch(album,@"^[1-9][0-9]{0,14}$")) {
        [a addAction:[UIAlertAction actionWithTitle:@"Buscar álbum completo en iTunes" style:UIAlertActionStyleDefault handler:^(UIAlertAction *action){ [self appleRequest:album lookup:YES]; }]];
        if (SXEMatch(track,@"^[1-9][0-9]{0,14}$")) {
            [a addAction:[UIAlertAction actionWithTitle:@"Abrir en Apple Music" style:UIAlertActionStyleDefault handler:^(UIAlertAction *action){
                NSURL *url = [NSURL URLWithString:[NSString stringWithFormat:@"https://music.apple.com/us/album/%@?i=%@",album,track]];
                [UIApplication.sharedApplication openURL:url options:@{} completionHandler:nil];
            }]];
        }
    }
    [a addAction:[UIAlertAction actionWithTitle:@"Cancelar" style:UIAlertActionStyleCancel handler:nil]];
    a.popoverPresentationController.sourceView = table;
    a.popoverPresentationController.sourceRect = [table rectForRowAtIndexPath:path];
    [self presentViewController:a animated:YES completion:nil];
}
- (void)favoriteAll {
    NSArray *songs = self.rows;
    if (!songs.count || songs.count>5000) { [self notice:@"Filtra entre 1 y 5.000 canciones."]; return; }
    NSString *title = [NSString stringWithFormat:@"¿Añadir %lu canciones a Guardados?",(unsigned long)songs.count];
    UIAlertController *a = [UIAlertController alertControllerWithTitle:title message:@"Se añadirán las canciones que aparecen en esta lista." preferredStyle:UIAlertControllerStyleAlert];
    [a addAction:[UIAlertAction actionWithTitle:@"Cancelar" style:UIAlertActionStyleCancel handler:nil]];
    [a addAction:[UIAlertAction actionWithTitle:@"Añadir" style:UIAlertActionStyleDefault handler:^(UIAlertAction *action){
        if (SXImportSaved(songs) != (NSInteger)songs.count) [self notice:@"No se pudieron guardar todas las canciones."];
        else [self notice:@"Se actualizó Guardados."];
    }]];
    [self presentViewController:a animated:YES completion:nil];
}
- (void)saveList {
    NSArray *songs = self.rows;
    if (!songs.count || songs.count > 5000) { [self notice:@"Filtra entre 1 y 5.000 canciones."]; return; }
    NSString *prompt = [NSString stringWithFormat:@"%lu canciones. Si has filtrado la lista, solo se añadirán las visibles.",(unsigned long)songs.count];
    UIAlertController *a = [UIAlertController alertControllerWithTitle:@"Crear lista" message:prompt preferredStyle:UIAlertControllerStyleAlert];
    [a addTextFieldWithConfigurationHandler:^(UITextField *field){
        field.placeholder = @"Nombre de la lista";
        field.text = SXEText(self.listName,160);
        field.clearButtonMode = UITextFieldViewModeWhileEditing;
    }];
    __weak UIAlertController *weakAlert = a;
    [a addAction:[UIAlertAction actionWithTitle:@"Cancelar" style:UIAlertActionStyleCancel handler:nil]];
    [a addAction:[UIAlertAction actionWithTitle:@"Guardar" style:UIAlertActionStyleDefault handler:^(UIAlertAction *action){
        NSString *name = SXEText(weakAlert.textFields.firstObject.text,160);
        if (!name.length) { [self notice:@"Elige un nombre de hasta 160 caracteres."]; return; }
        if (SXImportPlaylists(@[@{@"title":name,@"tracks":songs}]) != (NSInteger)songs.count) {
            [self notice:@"No se pudo guardar la lista. Revisa su nombre y tamaño."];
        } else [self notice:[NSString stringWithFormat:@"Lista guardada · %@",name]];
    }]];
    [self presentViewController:a animated:YES completion:nil];
}
- (void)fetch:(NSURL *)url kind:(NSString *)kind title:(NSString *)title {
    if (self.task || !url) return;
    if ([SXCall(@"options",nil)[@"offline"] boolValue]) {
        [self notice:@"Desactiva el modo sin conexión para consultar este servicio."]; return;
    }
    [self.search resignFirstResponder];
    SXEFetch *delegate = [SXEFetch new];
    delegate.body = [NSMutableData data];
    __weak SXExplorer *weakSelf = self;
    delegate.done = ^(NSDictionary *json, NSInteger status){
        SXExplorer *screen = weakSelf;
        if (!screen || !screen.task) return;
        screen.task = nil;
        [screen.tableView reloadData];
        if (screen.navigationController.topViewController != screen || screen.presentedViewController) return;
        if (!json) {
            [screen notice:status == 429 ? @"Límite temporal de consultas. Intenta de nuevo en un minuto." :
                          @"El servicio no respondió. No se ha alterado tu biblioteca."];
            return;
        }
        if ([kind isEqual:@"chart"]) {
            NSArray *chart = SXEChart(json);
            if (!chart) { [screen notice:@"El Top 50 está incompleto o temporalmente fuera de servicio."]; return; }
            [screen showTracks:chart title:title subtitle:json[@"date"] ranked:YES];
            return;
        }
        BOOL youtube = [kind isEqual:@"youtube"];
        NSArray *rows = json[youtube ? @"videos" : @"results"];
        if (![rows isKindOfClass:NSArray.class]) { [screen notice:@"El formato de la respuesta no es compatible."]; return; }
        NSMutableSet *seen = [NSMutableSet set];
        NSMutableArray *songs = [NSMutableArray array];
        for (id row in rows) {
            if (songs.count == (youtube ? 100 : 200)) break;
            NSDictionary *song = youtube ? SXEVideo(row) : SXEApple(row);
            if (!song) continue;
            id key = song[youtube ? @"youtube" : @"apple"];
            if ([seen containsObject:key]) continue;
            [seen addObject:key];
            [songs addObject:song];
        }
        NSString *caption = @"iTunes · Estados Unidos";
        if (youtube) caption = [json[@"partial"] isEqual:@YES] || rows.count != songs.count ? @"YouTube · Lista parcial" : @"YouTube · Lista pública";
        [screen showTracks:songs title:title subtitle:caption ranked:NO];
    };
    NSURLSessionConfiguration *cfg = NSURLSessionConfiguration.ephemeralSessionConfiguration;
    cfg.URLCache = nil; cfg.HTTPCookieStorage = nil; cfg.URLCredentialStorage = nil;
    cfg.timeoutIntervalForResource = 20;
    cfg.timeoutIntervalForRequest = 15;
    NSURLSession *session = [NSURLSession sessionWithConfiguration:cfg delegate:delegate delegateQueue:nil];
    self.task = [session dataTaskWithURL:url];
    [self.task resume];
    [self.tableView reloadData];
}
- (void)appleRequest:(NSString *)term lookup:(BOOL)album {
    if (self.lastApple && -self.lastApple.timeIntervalSinceNow < 3.0) { [self notice:@"Deja unos segundos entre búsquedas de Apple."]; return; }
    self.lastApple = NSDate.date;
    NSURLComponents *url = [NSURLComponents componentsWithString:album ? @"https://itunes.apple.com/lookup" : @"https://itunes.apple.com/search"];
    url.queryItems = @[[NSURLQueryItem queryItemWithName:album ? @"id" : @"term" value:term],
        [NSURLQueryItem queryItemWithName:@"media" value:@"music"],
        [NSURLQueryItem queryItemWithName:@"entity" value:@"song"],
        [NSURLQueryItem queryItemWithName:@"limit" value:album ? @"200" : @"50"],
        [NSURLQueryItem queryItemWithName:@"country" value:@"US"]];
    url.percentEncodedQuery = [url.percentEncodedQuery stringByReplacingOccurrencesOfString:@"+" withString:@"%2B"];
    [self fetch:url.URL kind:@"apple" title:album ? @"Álbum de iTunes" : term];
}
- (void)apple {
    NSString *term = SXEText(self.search.text,200);
    if (term.length < 2) {
        [self notice:@"Escribe una canción, artista o álbum en el buscador y vuelve a pulsar iTunes. Solo se enviará esa búsqueda a Apple."];
        return;
    }
    [self appleRequest:term lookup:NO];
}
- (void)chart {
    [self fetch:[NSURL URLWithString:@"https://www.sonexo.app/api/chart"] kind:@"chart" title:@"Top 50 global"];
}
- (void)review:(NSString *)text ext:(NSString *)ext name:(NSString *)name {
    if ([text hasPrefix:@"https://"] && text.length <= 2048 && ![text containsString:@"\n"]) {
        NSArray *items = SXEPublicList(text);
        if (!items) { [self notice:@"Usa una URL pública de YouTube que incluya list=."]; return; }
        UIAlertController *a = [UIAlertController alertControllerWithTitle:@"Consultar lista pública" message:@"Se enviará a sonexo.app el identificador de la lista de YouTube y, para un mix, el video inicial. Se mostrarán hasta 100 canciones para revisar." preferredStyle:UIAlertControllerStyleAlert];
        [a addAction:[UIAlertAction actionWithTitle:@"Cancelar" style:UIAlertActionStyleCancel handler:nil]];
        [a addAction:[UIAlertAction actionWithTitle:@"Consultar" style:UIAlertActionStyleDefault handler:^(UIAlertAction *action){
            NSURLComponents *url = [NSURLComponents componentsWithString:@"https://www.sonexo.app/api/youtube"];
            url.queryItems = items;
            [self fetch:url.URL kind:@"youtube" title:@"Lista de YouTube"];
        }]];
        [self presentViewController:a animated:YES completion:nil];
        return;
    }
    dispatch_async(dispatch_get_global_queue(QOS_CLASS_USER_INITIATED,0), ^{
        NSArray *songs = SXEParse(text,ext);
        dispatch_async(dispatch_get_main_queue(), ^{
            if (self.navigationController.topViewController != self) return;
            if (!songs.count) {
                [self notice:@"No se pudo interpretar la lista. Usa texto UTF-8, CSV con artista y título o M3U con etiquetas EXTINF. Máximo 2 MiB y 5.000 canciones."];
                return;
            }
            [self showTracks:songs title:name subtitle:@"Vista previa · Sin duplicados" ranked:NO];
        });
    });
}
- (void)importMenu {
    if (self.task) return;
    [self.search resignFirstResponder];
    UIAlertController *a = [UIAlertController alertControllerWithTitle:@"Importar una lista" message:@"Revisa el resultado y pulsa Crear lista. Puedes filtrar las canciones antes de importarlas." preferredStyle:UIAlertControllerStyleActionSheet];
    [a addAction:[UIAlertAction actionWithTitle:@"Pegar texto o enlace de YouTube" style:UIAlertActionStyleDefault handler:^(UIAlertAction *action){
        SXEEditor *editor = [SXEEditor new];
        __weak SXExplorer *screen = self;
        editor.submit = ^(NSString *text){ [screen review:text ext:@"" name:@"Lista importada"]; };
        [self.navigationController pushViewController:editor animated:YES];
    }]];
    [a addAction:[UIAlertAction actionWithTitle:@"Desde Archivos · TXT, CSV, M3U" style:UIAlertActionStyleDefault handler:^(UIAlertAction *action){
        NSMutableArray *types = [NSMutableArray arrayWithObject:UTTypePlainText];
        for (NSString *ext in @[@"csv",@"tsv",@"m3u",@"m3u8"]) {
            UTType *type = [UTType typeWithFilenameExtension:ext];
            if (type) [types addObject:type];
        }
        UIDocumentPickerViewController *picker = [[UIDocumentPickerViewController alloc] initForOpeningContentTypes:types asCopy:YES];
        picker.delegate = self;
        picker.allowsMultipleSelection = NO;
        [self presentViewController:picker animated:YES completion:nil];
    }]];
    [a addAction:[UIAlertAction actionWithTitle:@"Cancelar" style:UIAlertActionStyleCancel handler:nil]];
    a.popoverPresentationController.barButtonItem = self.toolbarItems.lastObject;
    [self presentViewController:a animated:YES completion:nil];
}
- (void)documentPicker:(UIDocumentPickerViewController *)controller didPickDocumentsAtURLs:(NSArray<NSURL *> *)urls {
    NSURL *url = urls.firstObject;
    if (!url.isFileURL) return;
    dispatch_async(dispatch_get_global_queue(QOS_CLASS_USER_INITIATED,0), ^{
        NSNumber *isFile = nil, *size = nil;
        [url getResourceValue:&isFile forKey:NSURLIsRegularFileKey error:NULL];
        [url getResourceValue:&size forKey:NSURLFileSizeKey error:NULL];
        NSString *text = nil;
        if (isFile.boolValue && size.unsignedIntegerValue > 0 && size.unsignedIntegerValue <= 2*1024*1024) {
            text = [NSString stringWithContentsOfURL:url encoding:NSUTF8StringEncoding error:NULL];
        }
        dispatch_async(dispatch_get_main_queue(), ^{
            [self review:text ext:url.pathExtension.lowercaseString name:SXEText(url.lastPathComponent.stringByDeletingPathExtension,160)];
        });
    });
}
@end
void SXShowExplore(UIViewController *host) {
    SXExplorer *screen = [[SXExplorer alloc] initWithStyle:UITableViewStyleInsetGrouped];
    UINavigationController *nav = [[UINavigationController alloc] initWithRootViewController:screen];
    nav.modalPresentationStyle = UIModalPresentationFormSheet;
    nav.overrideUserInterfaceStyle = UIUserInterfaceStyleDark;
    nav.view.tintColor = UIColor.systemTealColor;
    [host presentViewController:nav animated:YES completion:nil];
}

BOOL SXExploreSelfTest(void) {
    NSArray *txt = SXEParse(@"Björk - Jóga\nBjörk - Jóga\nZoé - Soñé - En vivo",@"txt");
    NSArray *csv = SXEParse(@"Track Name,Artist Name(s),Album Name\n\"I, II\",Alice,\"First\"", @"csv");
    NSArray *m3u = SXEParse(@"#EXTM3U\n#EXTINF:21,A - B\nhttps://untrusted.invalid/audio.mp3", @"m3u8");
    if (txt.count != 2 || csv.count != 1 || ![csv[0][@"title"] isEqual:@"I, II"] || m3u.count != 1 ||
        ![m3u[0][@"artist"] isEqual:@"A"] || SXEParse(@"A - B\ninvalid", @"txt")) return NO;
    if (SXEPublicList(@"https://youtube.com.invalid/playlist?list=ABC") ||
        SXEPublicList(@"https://www.youtube.com/playlist?list=ABC&list=XYZ") ||
        !SXEPublicList(@"https://music.youtube.com/playlist?list=ABCDE")) return NO;
    NSDictionary *song = SXEApple(@{@"kind":@"song",@"trackId":@45,@"collectionId":@321,@"artistName":@"A",@"trackName":@"T",@"artworkUrl100":@"https://untrusted.invalid/cover"});
    return song && [song[@"apple"] isEqual:@45] && !song[@"cover"] && !SXEApple(@{@"kind":@"movie"});
}
