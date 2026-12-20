// Inline lyrics. A sibling of the Rust canvas, so the video is never obscured
// by a presenting controller or a sheet's dimming view.
#import "SXBridge.h"
#import <UIKit/UIKit.h>
#import <QuartzCore/QuartzCore.h>
#import <math.h>

static NSString *SXWord(id value) {
    if (![value isKindOfClass:NSString.class] || [value isEqual:@"null"]) return @"";
    return [value stringByTrimmingCharactersInSet:NSCharacterSet.whitespaceAndNewlineCharacterSet];
}

static double SXNumber(id n) {
    return [n isKindOfClass:NSNumber.class] && isfinite([n doubleValue]) ? [n doubleValue] : 0;
}

// Each row is [start time in seconds, plain text]. Preserve empty time tags as
// instrumental breaks, repeated tags as repeated lines, and global offsets.
static NSArray<NSArray *> *SXParseLyrics(NSString *text) {
    NSMutableArray *rows = [NSMutableArray array];
    __block double offset = 0;
    __block NSUInteger count = 0;
    [text enumerateLinesUsingBlock:^(NSString *raw, BOOL *stop) {
        if (++count > 5000 || rows.count >= 5000) { *stop = YES; return; }
        NSString *line = SXWord(raw);
        if (line.length > 4096) return;
        NSMutableArray *timestamps = [NSMutableArray array];
        while ([line hasPrefix:@"["] && timestamps.count < 64) {
            NSRange end = [line rangeOfString:@"]"];
            if (end.location == NSNotFound) break;
            NSScanner *tag = [NSScanner scannerWithString:[line substringWithRange:NSMakeRange(1, end.location-1)]];
            tag.locale = [NSLocale localeWithLocaleIdentifier:@"en_US_POSIX"];
            int minutes = 0;
            double seconds = 0, ms = 0;
            if ([tag scanString:@"offset:" intoString:NULL]) {
                if ([tag scanDouble:&ms] && tag.isAtEnd && isfinite(ms)) offset = ms/1000.;
            } else if ([tag scanInt:&minutes] && minutes >= 0 && minutes < 600 &&
                       [tag scanString:@":" intoString:NULL] && [tag scanDouble:&seconds] &&
                       seconds >= 0 && seconds < 60 && tag.isAtEnd) {
                [timestamps addObject:@(60.*minutes + seconds)];
            }
            line = [line substringFromIndex:NSMaxRange(end)];
        }
        NSString *verse = SXWord(line);
        for (NSNumber *time in timestamps) {
            if (rows.count >= 5000) break;
            [rows addObject:@[time, verse]];
        }
    }];
    [rows sortWithOptions:NSSortStable usingComparator:^NSComparisonResult(NSArray *a, NSArray *b) {
        return [a.firstObject compare:b.firstObject];
    }];
    NSMutableArray *result = [NSMutableArray array];
    for (NSArray *row in rows) {
        if (!result.count && ![row[1] length]) continue;
        double seconds = [row[0] doubleValue] - offset;
        [result addObject:@[@(MAX(0., seconds)), row[1]]];
    }
    return result;
}

static NSInteger SXCurrentLine(NSArray<NSArray *> *lines, double position) {
    NSInteger lo = 0, hi = (NSInteger)lines.count;
    while (lo < hi) {
        NSInteger mid = lo + (hi-lo)/2;
        if ([lines[mid][0] doubleValue] <= position) lo = mid+1;
        else hi = mid;
    }
    return lo-1;
}

static BOOL SXEquivalent(NSString *a, NSString *b) {
    return a.length && b.length &&
        [a compare:b options:NSCaseInsensitiveSearch|NSDiacriticInsensitiveSearch] == NSOrderedSame;
}

// Prefer the same recording over a cover that happens to have timed lyrics.
static NSDictionary *SXChooseLyrics(NSArray *matches, NSDictionary *track) {
    double bestScore = -1e6, duration = SXNumber(track[@"duration"]);
    NSString *title = SXWord(track[@"title"]), *artist = SXWord(track[@"artist"]);
    NSDictionary *best = nil;
    for (NSDictionary *item in matches) {
        if (![item isKindOfClass:NSDictionary.class]) continue;
        NSString *name = SXWord(item[@"trackName"]), *band = SXWord(item[@"artistName"]);
        if (!SXEquivalent(title, name) || (artist.length && !SXEquivalent(artist, band)
            && ![band localizedCaseInsensitiveContainsString:artist]
            && !(band.length && [artist localizedCaseInsensitiveContainsString:band]))) continue;
        BOOL timed = SXWord(item[@"syncedLyrics"]).length > 0;
        if (!timed && !SXWord(item[@"plainLyrics"]).length && !SXNumber(item[@"instrumental"])) continue;
        double d = SXNumber(item[@"duration"]);
        double score = (SXEquivalent(band, artist) ? 40 : 0) + (timed ? 5 : 0);
        if (SXEquivalent(SXWord(track[@"album"]), SXWord(item[@"albumName"]))) score += 6;
        if (duration > 0 && d > 0) score -= MIN(24., fabs(duration-d));
        if (score > bestScore) { best = item; bestScore = score; }
    }
    return best;
}

BOOL SXLyricsSelfTest(void) {
    NSArray *rows = SXParseLyrics(@"[ar:Test]\n[0:0]\n[00:05.25][00:07]A\n[00:06]\n[00:01]B\n[00:65]x\n[offset:+500]");
    NSDictionary *t = @{@"title":@"Sol", @"artist":@"Azul", @"duration":@80};
    NSDictionary *other = @{@"trackName":@"Sol", @"artistName":@"Azul", @"duration":@151, @"syncedLyrics":@"[0:1]A"};
    NSDictionary *same = @{@"trackName":@"Sol", @"artistName":@"Azul", @"duration":@80, @"plainLyrics":@"A"};
    return [rows isEqual:@[@[@0.5, @"B"], @[@4.75, @"A"], @[@5.5, @""], @[@6.5, @"A"]]]
        && SXCurrentLine(rows, 0) == -1 && SXCurrentLine(rows, 4.75) == 1
        && SXCurrentLine(rows, 80) == 3 && !SXParseLyrics(@"[x:y]bad").count
        && SXChooseLyrics(@[NSNull.null, other, same], t) == same;
}

static UIView *SXPlayerInside(UIView *parent) {
    if ([parent isKindOfClass:NSClassFromString(@"WKWebView")]) return parent;
    for (UIView *v in parent.subviews) {
        UIView *match = SXPlayerInside(v);
        if (match) return match;
    }
    return nil;
}

static CFTimeInterval SXRetryAfter;
static BOOL SXAllowedLyrics;

@interface SXLyricsPanel : UIView <UITableViewDelegate, UITableViewDataSource>
@property(nonatomic, strong) UILabel *titleLabel, *sourceLabel, *message;
@property(nonatomic, strong) UIButton *closeButton, *action;
@property(nonatomic, strong) UITableView *table;
@property(nonatomic, strong) NSTimer *timer;
@property(nonatomic, strong) NSURLSessionDataTask *task;
@property(nonatomic, copy) NSArray<NSArray *> *rows;
@property(nonatomic, copy) NSArray *identity;
@property(nonatomic) NSInteger active;
@property(nonatomic) NSUInteger generation;
@property(nonatomic) double duration, resumeAt, fetchAt;
@property(nonatomic) BOOL timed, synced, wasDragging;
- (void)tick;
@end

@implementation SXLyricsPanel
- (instancetype)initWithFrame:(CGRect)frame {
    self = [super initWithFrame:frame];
    if (!self) return nil;
    self.backgroundColor = [UIColor colorWithRed:0.072 green:0.09 blue:0.169 alpha:1];
    self.tintColor = [UIColor colorWithRed:.32 green:.89 blue:.85 alpha:1];
    self.clipsToBounds = YES;
    self.layer.cornerRadius = 21;
    self.layer.cornerCurve = kCACornerCurveContinuous;
    self.layer.borderWidth = 0.5;
    self.layer.borderColor = [UIColor colorWithWhite:1 alpha:.18].CGColor;
    self.accessibilityIdentifier = @"iSonexo.Lyrics";
    _titleLabel = [UILabel new];
    _titleLabel.font = [UIFont systemFontOfSize:17 weight:UIFontWeightSemibold];
    _titleLabel.textColor = UIColor.whiteColor;
    _titleLabel.accessibilityTraits |= UIAccessibilityTraitHeader;
    _sourceLabel = [UILabel new];
    _sourceLabel.font = [UIFont systemFontOfSize:12 weight:UIFontWeightMedium];
    _sourceLabel.textColor = self.tintColor;
    _closeButton = [UIButton buttonWithType:UIButtonTypeSystem];
    [_closeButton setImage:[UIImage systemImageNamed:@"xmark.circle.fill"] forState:UIControlStateNormal];
    _closeButton.accessibilityLabel = @"Cerrar letra";
    [_closeButton addTarget:self action:@selector(dismissPanel) forControlEvents:UIControlEventTouchUpInside];
    _table = [[UITableView alloc] initWithFrame:CGRectZero style:UITableViewStylePlain];
    _table.separatorStyle = UITableViewCellSeparatorStyleNone;
    _table.backgroundColor = UIColor.clearColor;
    _table.contentInsetAdjustmentBehavior = UIScrollViewContentInsetAdjustmentNever;
    _table.delegate = self;
    _table.dataSource = self;
    _table.rowHeight = UITableViewAutomaticDimension;
    _table.estimatedRowHeight = 60;
    [_table registerClass:UITableViewCell.class forCellReuseIdentifier:@"lyric"];
    _message = [UILabel new];
    _message.numberOfLines = 0;
    _message.adjustsFontSizeToFitWidth = YES;
    _message.minimumScaleFactor = .75;
    _message.textAlignment = NSTextAlignmentCenter;
    _message.font = [UIFont preferredFontForTextStyle:UIFontTextStyleSubheadline];
    _message.textColor = UIColor.secondaryLabelColor;
    _action = [UIButton buttonWithType:UIButtonTypeSystem];
    [_action addTarget:self action:@selector(retry) forControlEvents:UIControlEventTouchUpInside];
    for (UIView *v in @[_table,_titleLabel,_sourceLabel,_closeButton,_message,_action]) [self addSubview:v];
    __weak SXLyricsPanel *weak = self;
    _timer = [NSTimer scheduledTimerWithTimeInterval:.15 repeats:YES block:^(NSTimer *timer) {
        SXLyricsPanel *panel = weak;
        if (panel.superview) [panel tick];
        else [timer invalidate];
    }];
    return self;
}

- (void)dismissPanel {
    _generation++;
    [_task cancel];
    [_timer invalidate];
    [self removeFromSuperview];
}

- (void)layoutSubviews {
    [super layoutSubviews];
    CGFloat w = self.bounds.size.width, h = self.bounds.size.height;
    _titleLabel.frame = CGRectMake(18, 11, w-70, 22);
    _sourceLabel.frame = CGRectMake(18, 34, w-62, 17);
    _closeButton.frame = CGRectMake(w-51, 7, 44, 44);
    _table.frame = CGRectMake(0, 56, w, MAX(0,h-56));
    CGFloat actionHeight = _action.hidden ? 0 : 44;
    _message.frame = CGRectMake(13, 51, w-26, MAX(0,h-57-actionHeight));
    _action.frame = CGRectMake(8, h-48, w-16, 44);
}

// Keep native transport controls reachable. In video mode the panel is
// anchored to the actual web-view frame, including after Split View changes.
- (void)placeWithVideo:(BOOL)video {
    UIView *root = self.superview;
    CGRect safe = UIEdgeInsetsInsetRect(root.bounds,root.safeAreaInsets);
    CGFloat w = safe.size.width, h = safe.size.height;
    CGRect panel;
    if (video) {
        UIView *player = SXPlayerInside(root);
        if (!player) { self.hidden = YES; return; }
        CGRect movie = [player convertRect:player.bounds toView:root];
        CGFloat right = CGRectGetMaxX(safe)-CGRectGetMaxX(movie);
        CGFloat below = CGRectGetMaxY(safe)-CGRectGetMaxY(movie);
        if (right >= 200 && right*(h-48) >= below*w)
            panel = CGRectMake(CGRectGetMaxX(movie), CGRectGetMinY(safe)+48, right, h-48);
        else panel = CGRectMake(CGRectGetMinX(safe), CGRectGetMaxY(movie), w, below);
    } else {
        // Search, the file picker and the privacy page replace the canvas.
        // Do not let this floating panel capture taps in those destinations.
        Class mapType = NSClassFromString(@"ISonexoMap");
        if (mapType && root == root.window.rootViewController.view) {
            BOOL hasMap = NO;
            for (UIView *wrap in root.subviews) {
                if (wrap == self) continue;
                for (UIView *view in wrap.subviews) {
                    if ([view isKindOfClass:mapType]) { hasMap = YES; break; }
                    for (UIView *child in view.subviews) if ([child isKindOfClass:mapType]) { hasMap=YES; break; }
                    if (hasMap) break;
                }
                if (hasMap) break;
            }
            if (!hasMap) { [self dismissPanel]; return; }
        }
        BOOL wide = w > h*1.24 && w >= 550;
        CGFloat transport = wide ? MIN(410,MAX(282,w*.44))+10 : 0;
        CGFloat bottom = wide ? 0 : (h < 400 ? 180 : 209);
        CGFloat width = MIN(690,w-transport);
        panel = CGRectMake(CGRectGetMinX(safe)+(w-transport-width)*.5, CGRectGetMinY(safe)+47,
                           width, h-47-bottom);
    }
    if (panel.size.width < 180 || panel.size.height < 124) { [self dismissPanel]; return; }
    self.hidden = NO;
    CGRect target = CGRectInset(panel, 5, 4);
    if (!CGRectEqualToRect(target,self.frame)) self.frame = target;
    if (root.subviews.lastObject != self) [root bringSubviewToFront:self];
}

- (void)status:(NSString *)message action:(NSString *)title {
    _message.text = message;
    _message.hidden = !message.length;
    _action.hidden = !title.length;
    [_action setTitle:title forState:UIControlStateNormal];
    [self setNeedsLayout];
}

- (void)retry {
    SXAllowedLyrics = YES;
    self.identity = nil;
    [self tick];
}

- (void)loadTrack:(NSDictionary *)track {
    NSUInteger generation = _generation;
    NSMutableDictionary *fields = [track mutableCopy];
    NSString *artist = SXWord(track[@"artist"]);
    NSString *title = SXWord(track[@"title"]);
    if ([artist isEqual:@"En mi dispositivo"]) artist = @"";
    fields[@"artist"] = artist;
    if (!title.length || title.length > 250 || artist.length > 250) {
        [self status:@"La pista necesita un título válido." action:nil]; return;
    }
    if (CACurrentMediaTime() < SXRetryAfter) {
        [self status:@"LRCLIB está ocupado. Inténtalo más tarde." action:@"Reintentar"]; return;
    }
    NSURLComponents *url = [NSURLComponents componentsWithString:@"https://lrclib.net/api/search"];
    NSMutableArray *items = [NSMutableArray arrayWithObject:[NSURLQueryItem queryItemWithName:@"track_name" value:title]];
    if (artist.length) [items addObject:[NSURLQueryItem queryItemWithName:@"artist_name" value:artist]];
    url.queryItems = items;
    url.percentEncodedQuery = [url.percentEncodedQuery stringByReplacingOccurrencesOfString:@"+" withString:@"%2B"];
    NSMutableURLRequest *request = [NSMutableURLRequest requestWithURL:url.URL
        cachePolicy:NSURLRequestUseProtocolCachePolicy timeoutInterval:12];
    NSString *version = [NSBundle.mainBundle objectForInfoDictionaryKey:@"CFBundleShortVersionString"];
    [request setValue:[NSString stringWithFormat:@"iSonexo v%@ (https://github.com/Ludwiing/sonexo-native)",version] forHTTPHeaderField:@"User-Agent"];
    [request setValue:@"application/json" forHTTPHeaderField:@"Accept"];
    static NSURLSession *session;
    if (!session) session = [NSURLSession sessionWithConfiguration:NSURLSessionConfiguration.ephemeralSessionConfiguration];
    __weak SXLyricsPanel *weak = self;
    self.task = [session dataTaskWithRequest:request completionHandler:^(NSData *data, NSURLResponse *response, NSError *error) {
        if (error.code == NSURLErrorCancelled) return;
        NSHTTPURLResponse *http = (NSHTTPURLResponse *)response;
        NSInteger status = http.statusCode;
        BOOL ok = !error && status == 200 && data.length > 0 && data.length <= 6*1024*1024 &&
                  [http.MIMEType.lowercaseString containsString:@"json"];
        id json = ok ? [NSJSONSerialization JSONObjectWithData:data options:0 error:NULL] : nil;
        BOOL valid = [json isKindOfClass:NSArray.class];
        NSDictionary *record = valid ? SXChooseLyrics(json, fields) : nil;
        NSString *lrc = SXWord(record[@"syncedLyrics"]);
        NSArray *rows = lrc.length <= 300000 ? SXParseLyrics(lrc) : @[];
        BOOL timed = rows.count > 0;
        if (!timed) {
            NSString *plain = SXWord(record[@"plainLyrics"]);
            NSMutableArray *plainRows = [NSMutableArray array];
            if (plain.length <= 300000) [plain enumerateLinesUsingBlock:^(NSString *line, BOOL *stop) {
                if (plainRows.count >= 5000) { *stop = YES; return; }
                if (line.length && line.length <= 4096) [plainRows addObject:@[@0, line]];
            }];
            rows = plainRows;
        }
        dispatch_async(dispatch_get_main_queue(), ^{
            if (status == 429 || status == 503) {
                NSTimeInterval delay = [http valueForHTTPHeaderField:@"Retry-After"].doubleValue;
                SXRetryAfter = MAX(SXRetryAfter, CACurrentMediaTime()+(delay > 0 ? delay : 30)+1);
            }
            SXLyricsPanel *panel = weak;
            if (!panel.superview || panel.generation != generation) return;
            panel.task = nil;
            panel.timed = timed;
            panel.duration = SXNumber(record[@"duration"]);
            panel.rows = rows;
            if (!valid) [panel status:@"No se pudo consultar LRCLIB." action:@"Reintentar"];
            else if (SXNumber(record[@"instrumental"])) [panel status:@"Pista instrumental" action:nil];
            else if (!rows.count) [panel status:@"No encontramos una letra para esta versión." action:@"Reintentar"];
            else [panel status:nil action:nil];
            [panel.table reloadData];
            [panel tick];
        });
    }];
    [_task resume];
}

- (void)tick {
    if (!self.superview || UIApplication.sharedApplication.applicationState != UIApplicationStateActive) return;
    // A native sheet owns input while it is presented. Never put the panel
    // above a modal or its transition view. On dismissal, recompute the
    // available area before making it interactive again.
    UIViewController *root = self.window.rootViewController;
    if (root.presentedViewController && self.superview == root.view) {
        self.hidden = YES;
        return;
    }
    NSDictionary *track = SXTrack();
    if (!track.count) return;
    [self placeWithVideo:SXNumber(track[@"video"]) != 0];
    if (!self.superview || self.hidden) return;
    NSString *title = SXWord(track[@"title"]), *artist = SXWord(track[@"artist"]);
    NSArray *identity = @[track[@"id"] ?: @"", title, artist];
    double now = CACurrentMediaTime();
    if (![identity isEqual:_identity]) {
        _generation++;
        [_task cancel];
        self.identity = identity;
        _titleLabel.text = artist.length ? [NSString stringWithFormat:@"%@ · %@", title, artist] : title;
        _sourceLabel.text = @"Letra · LRCLIB";
        self.rows = @[];
        _timed = _synced = NO;
        _active = -1;
        _resumeAt = _fetchAt = 0;
        [_table reloadData];
        [_table setContentOffset:CGPointZero animated:NO];
        if (!SXAllowedLyrics) {
            [self status:@"Con el panel abierto, LRCLIB recibirá el título y el artista de cada pista." action:@"Permitir esta sesión"];
        } else {
            [self status:@"Buscando letra…" action:nil];
            _fetchAt = now+.38;
        }
    }
    if (_fetchAt > 0 && now >= _fetchAt) { _fetchAt = 0; [self loadTrack:track]; }
    if (!_rows.count) return;
    double time = SXNumber(track[@"position"]), duration = SXNumber(track[@"duration"]);
    // Do not treat the beginning of an Apple preview as the song's beginning.
    BOOL synced = _timed && [track[@"position"] isKindOfClass:NSNumber.class] && time >= 0 &&
                  duration > 0 && (_duration <= 0 || fabs(duration-_duration) <= 4.);
    BOOL changed = synced != _synced;
    _synced = synced;
    _sourceLabel.text = synced ? @"LRCLIB · Toca un verso para saltar" : @"LRCLIB · Letra sin sincronizar";
    NSInteger next = synced ? SXCurrentLine(_rows,time) : -1;
    if (next != _active || changed) {
        _active = next;
        for (NSIndexPath *index in _table.indexPathsForVisibleRows)
            [self style:[_table cellForRowAtIndexPath:index] row:index.row];
        _wasDragging = YES;
    }
    if (_wasDragging && _active >= 0 && now >= _resumeAt && !_table.isDragging && !_table.isDecelerating &&
        !UIAccessibilityIsVoiceOverRunning()) {
        _wasDragging = NO;
        [_table scrollToRowAtIndexPath:[NSIndexPath indexPathForRow:_active inSection:0]
                      atScrollPosition:UITableViewScrollPositionMiddle animated:!UIAccessibilityIsReduceMotionEnabled()];
    }
}

- (NSInteger)tableView:(UITableView *)table numberOfRowsInSection:(NSInteger)section { return _rows.count; }

- (void)style:(UITableViewCell *)cell row:(NSInteger)i {
    if (i < 0 || i >= (NSInteger)_rows.count) return;
    NSString *text = _rows[i][1];
    BOOL current = _synced && i == _active;
    UIListContentConfiguration *config = [UIListContentConfiguration cellConfiguration];
    config.text = text.length ? text : @"•  •  •";
    config.textProperties.numberOfLines = 0;
    config.textProperties.color = current ? UIColor.whiteColor :
        [UIColor colorWithWhite:1 alpha:_synced ? .51 : .89];
    config.textProperties.font = [[UIFontMetrics metricsForTextStyle:UIFontTextStyleTitle2]
        scaledFontForFont:[UIFont systemFontOfSize:self.bounds.size.width > 500 ? 27 : 22
                                              weight:current ? UIFontWeightBold : UIFontWeightSemibold]];
    config.directionalLayoutMargins = NSDirectionalEdgeInsetsMake(11, current ? 23 : 17, 11, 16);
    cell.contentConfiguration = config;
    cell.accessibilityTraits = (_synced && text.length ? UIAccessibilityTraitButton : UIAccessibilityTraitStaticText) |
        (current ? UIAccessibilityTraitSelected : 0);
    cell.accessibilityLabel = text.length ? text : @"Interludio";
    [cell.contentView.layer removeAnimationForKey:@"interlude"];
    if (current && !text.length && !UIAccessibilityIsReduceMotionEnabled()) {
        CABasicAnimation *pulse = [CABasicAnimation animationWithKeyPath:@"opacity"];
        pulse.fromValue = @0.4;
        pulse.toValue = @1;
        pulse.duration = .7;
        pulse.autoreverses = YES;
        pulse.repeatCount = HUGE_VALF;
        [cell.contentView.layer addAnimation:pulse forKey:@"interlude"];
    }
}

- (UITableViewCell *)tableView:(UITableView *)table cellForRowAtIndexPath:(NSIndexPath *)index {
    UITableViewCell *cell = [table dequeueReusableCellWithIdentifier:@"lyric" forIndexPath:index];
    cell.selectionStyle = UITableViewCellSelectionStyleNone;
    cell.backgroundColor = UIColor.clearColor;
    [self style:cell row:index.row];
    return cell;
}

- (void)scrollViewWillBeginDragging:(UIScrollView *)scroll {
    _resumeAt = CACurrentMediaTime()+5;
    _wasDragging = YES;
}

- (void)tableView:(UITableView *)table didSelectRowAtIndexPath:(NSIndexPath *)index {
    if (!_synced || index.row >= (NSInteger)_rows.count || ![_rows[index.row][1] length]) return;
    NSDictionary *track = SXTrack();
    if (![_identity isEqual:@[track[@"id"] ?: @"", SXWord(track[@"title"]), SXWord(track[@"artist"])]]) return;
    _resumeAt = 0;
    SXSeek([_rows[index.row][0] doubleValue]);
}
@end

void SXShowLyrics(UIViewController *host) {
    if (!host) return;
    // Anchor to the playback screen even when the action comes from a menu.
    host = host.view.window.rootViewController ?: host;
    for (UIView *child in host.view.subviews) {
        if ([child isKindOfClass:SXLyricsPanel.class]) {
            [(SXLyricsPanel *)child dismissPanel];
            return;
        }
    }
    SXLyricsPanel *panel = [[SXLyricsPanel alloc] initWithFrame:CGRectZero];
    [host.view addSubview:panel];
    // The Rust view may still have a mutable borrow while handling a tap.
    dispatch_async(dispatch_get_main_queue(), ^{ [panel tick]; });
}
