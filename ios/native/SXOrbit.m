// Mi Órbita. The on-device store contains only stable track identifiers.
// Public links use the Selection / SharedOrbit wire format in desktop/src/share.rs.
#import "SXBridge.h"
#import <UIKit/UIKit.h>
#import <QuartzCore/QuartzCore.h>
#import <math.h>
#import <UniformTypeIdentifiers/UniformTypeIdentifiers.h>

static UIColor *SXInk(unsigned rgb, CGFloat opacity) {
    return [UIColor colorWithRed:((rgb >> 16) & 255) / 255.0 green:((rgb >> 8) & 255) / 255.0
                            blue:(rgb & 255) / 255.0 alpha:opacity];
}
static BOOL OString(id value, NSUInteger max) {
    return [value isKindOfClass:NSString.class] && [value length] <= max &&
        [value rangeOfCharacterFromSet:NSCharacterSet.controlCharacterSet].location == NSNotFound;
}
static BOOL ONumber(id value, double max) {
    return [value isKindOfClass:NSNumber.class] && [value doubleValue] >= 0 && [value doubleValue] <= max;
}
static BOOL OMatch(NSString *s, NSString *pattern) {
    return [s isKindOfClass:NSString.class] && [s rangeOfString:pattern options:NSRegularExpressionSearch].location != NSNotFound;
}
static NSString *const OStore = @"sonexo.galaxies.v1";
static BOOL OValid(id map) {
    if (![map isKindOfClass:NSDictionary.class] || !OString(map[@"name"],240) ||
        !ONumber(map[@"orbit"],1) || ![map[@"scores"] isKindOfClass:NSArray.class] ||
        ![map[@"weights"] isKindOfClass:NSArray.class] || ![map[@"tracks"] isKindOfClass:NSArray.class]) return NO;
    NSArray *tracks = map[@"tracks"], *weights = map[@"weights"], *scores = map[@"scores"];
    if (!tracks.count || tracks.count > 1000 || [NSSet setWithArray:tracks].count != tracks.count ||
        weights.count != 8 || tracks.count != scores.count) return NO;
    for (id track in tracks) if (!OString(track,4096) || ![track length]) return NO;
    for (id n in scores) if (!ONumber(n,100.000001)) return NO;
    for (id n in weights) if (!ONumber(n,100) || [n doubleValue] != [n integerValue]) return NO;
    return YES;
}
NSArray<NSDictionary *> *SXGalaxies(void) {
    NSMutableArray *all = [NSMutableArray array];
    for (id map in [NSUserDefaults.standardUserDefaults arrayForKey:OStore])
        if (OValid(map)) [all addObject:map];
    return [all copy];
}
BOOL SXMergeGalaxies(NSArray<NSDictionary *> *incoming) {
    if (![incoming isKindOfClass:NSArray.class] || incoming.count > 256) return NO;
    NSMutableArray *maps = SXGalaxies().mutableCopy;
    for (NSDictionary *map in incoming) {
        if (!OValid(map)) return NO;
        NSDictionary *safe = [map dictionaryWithValuesForKeys:@[@"name",@"orbit",@"tracks",@"scores",@"weights"]];
        if (![maps containsObject:safe]) [maps addObject:safe];
    }
    if (maps.count > 256) return NO;
    [NSUserDefaults.standardUserDefaults setObject:maps forKey:OStore];
    return YES;
}
static NSArray *OTuple(NSDictionary *track) {
    // Never export local paths, private identifiers, preview URLs, activity or usernames.
    NSString *albumID = [track[@"album_id"] description];
    if (!OMatch(albumID, @"^[0-9]{1,15}$") || [albumID isEqual:@"0"]) albumID = @"";
    NSString *title = track[@"title"], *artist = track[@"artist"], *album = track[@"album"] ?: @"";
    if (!OString(title,200) || !title.length || !OString(artist,160) || !artist.length || !OString(album,180)) return nil;
    NSMutableArray *genres=[NSMutableArray array];
    if ([track[@"genres"] isKindOfClass:NSArray.class]) {
        for (id genre in track[@"genres"]) {
            if (OString(genre,60)) [genres addObject:genre];
            if (genres.count==4) break;
        }
    }
    NSString *apple=[track[@"apple"] description];
    NSNumber *store=OMatch(apple,@"^[0-9]{1,15}$") ? @(apple.longLongValue) : @0;
    return @[albumID,title,artist,album,ONumber(track[@"year"],2200) ? track[@"year"] : @0,@"",store,genres];
}
static NSArray *OFields(void) {
    return @[@"style",@"genre",@"tempo",@"lyrics",@"era",@"chords",@"progression",@"structure"];
}
static NSString *OLink(NSArray<NSDictionary *> *tracks, BOOL personal) {
    if (!tracks.count || tracks.count > (personal ? 500 : 9)) return nil;
    NSMutableArray *rows = [NSMutableArray array];
    NSArray *root = nil;
    for (NSDictionary *track in tracks) {
        NSArray *tuple = OTuple(track);
        if (!tuple) return nil;
        if (personal) [rows addObject:tuple];
        else if (!root) root = tuple;
        else {
            NSInteger score = lround(240 * fmin(100,fmax(0,[track[@"score"] doubleValue])));
            NSMutableArray *criteria = [NSMutableArray array];
            NSArray *raw = track[@"criteria"];
            if ([raw isKindOfClass:NSArray.class]) {
                for (NSUInteger i=0;i<MIN(raw.count,8);++i) {
                    if ([OFields() containsObject:raw[i]]) [criteria addObject:raw[i]];
                    else if ([raw[i] isKindOfClass:NSNumber.class] && [raw[i] boolValue]) [criteria addObject:OFields()[i]];
                }
            }
            [rows addObject:@[tuple,@(score),@NO,@([track[@"star"] boolValue]),criteria,@([track[@"linked"] boolValue])]];
        }
    }
    id payload = personal ? (id)@{@"view":@"songs",@"orbit":rows,@"albums":@[]} : @[root,rows];
    NSData *bytes = [NSJSONSerialization dataWithJSONObject:payload options:0 error:nil];
    NSString *s = [[[bytes base64EncodedStringWithOptions:0] stringByReplacingOccurrencesOfString:@"+" withString:@"-"]
                     stringByReplacingOccurrencesOfString:@"/" withString:@"_"];
    s = [s stringByReplacingOccurrencesOfString:@"=" withString:@""];
    if (!s.length || s.length > 20000) return nil;
    return [@"https://www.sonexo.app/#g=" stringByAppendingString:s];
}
// Resolve a public reference against trusted metadata only. Never request a link's artwork.
static NSDictionary *OResolve(NSArray *tuple, NSArray *catalog) {
    if (![tuple isKindOfClass:NSArray.class] || (tuple.count!=2 && tuple.count!=8) ||
        !OString(tuple[0],120) || !OString(tuple[1],200) || ![tuple[1] length]) return nil;
    if (tuple.count==8 && (!OString(tuple[2],160) || !OString(tuple[3],180))) return nil;
    for (NSDictionary *track in catalog) {
        if ([track[@"local"] boolValue] || ![track[@"title"] isEqual:tuple[1]]) continue;
        if (([tuple[0] length] && [[track[@"album_id"] description] isEqual:tuple[0]] &&
             (tuple.count==2 || [track[@"artist"] isEqual:tuple[2]])) ||
            (tuple.count==8 && [track[@"artist"] isEqual:tuple[2]] && ([(track[@"album"] ?: @"") isEqual:tuple[3]] || [track[@"id"] hasPrefix:@"import:"])))
            return track;
    }
    return nil;
}
static NSDictionary *OReadPayload(id data, NSArray *catalog) {
    BOOL personal = [data isKindOfClass:NSDictionary.class];
    NSMutableArray *ids = [NSMutableArray array], *scores = [NSMutableArray array];
    NSString *name = @"Órbita compartida";
    if (personal) {
        NSArray *tracks=data[@"orbit"], *albums=data[@"albums"];
        if (![tracks isKindOfClass:NSArray.class] || ![albums isKindOfClass:NSArray.class] ||
            tracks.count + albums.count > 500 ||
            ![@[@"songs",@"albums",@"artists",@"genres"] containsObject:data[@"view"]]) return nil;
        for (NSArray *tuple in tracks) {
            NSDictionary *t = OResolve(tuple,catalog);
            if (t && ![ids containsObject:t[@"id"]]) [ids addObject:t[@"id"]];
        }
        if (!tracks.count && [data[@"view"] isEqual:@"albums"]) {
            for (NSArray *album in albums) {
                if (![album isKindOfClass:NSArray.class] || (album.count!=2 && album.count!=8) ||
                    !OString(album[0],120) || ![album[1] isEqual:@""]) return nil;
                for (NSDictionary *track in catalog) {
                    if ([track[@"local"] boolValue] || ![album[0] length] ||
                        ![[track[@"album_id"] description] isEqual:album[0]]) continue;
                    if (![ids containsObject:track[@"id"]]) [ids addObject:track[@"id"]];
                    if (ids.count > 1000) return nil;
                }
            }
        }
        for (NSUInteger i=0; i<ids.count;i++) [scores addObject:@0];
    } else {
        if (![data isKindOfClass:NSArray.class] || [data count]!=2 ||
            ![data[1] isKindOfClass:NSArray.class] || [data[1] count]>8) return nil;
        NSDictionary *center = OResolve(data[0],catalog);
        if (!center) return nil;
        [ids addObject:center[@"id"]]; [scores addObject:@100]; name=center[@"title"];
        for (NSArray *row in data[1]) {
            if (![row isKindOfClass:NSArray.class] || row.count!=6 || !ONumber(row[1],24000) ||
                ![row[4] isKindOfClass:NSArray.class] || [row[4] count]>8) return nil;
            for (id criterion in row[4]) if (![OFields() containsObject:criterion]) return nil;
            NSDictionary *t = OResolve(row[0],catalog);
            if (!t || [ids containsObject:t[@"id"]]) continue;
            [ids addObject:t[@"id"]]; [scores addObject:@([row[1] doubleValue]/240.0)];
        }
    }
    NSDictionary *map = @{@"tracks":ids,@"scores":scores,@"weights":@[@95,@90,@60,@20,@8,@30,@75,@18],
                          @"name":name,@"orbit":@(personal)};
    return OValid(map) ? map : nil;
}

// Portable Desktop snapshots are UTF-8 share::Map JSON. Project a narrow set
// of metadata in both directions. Imported IDs must never identify a local file.
static const NSUInteger OFileLimit = 4*1024*1024;
static BOOL OBoolean(id value) {
    return [value isKindOfClass:NSNumber.class] &&
        CFGetTypeID((__bridge CFTypeRef)value)==CFBooleanGetTypeID();
}
static BOOL OInteger(id value, NSUInteger max) {
    return ONumber(value,max) && !OBoolean(value) && [value doubleValue] == [value integerValue];
}
static NSString *OLabel(id value, NSUInteger max) {
    if (!OString(value,max)) return nil;
    return [value stringByTrimmingCharactersInSet:NSCharacterSet.whitespaceAndNewlineCharacterSet];
}
static NSDictionary *OFileTrack(id row, BOOL writing) {
    if (![row isKindOfClass:NSDictionary.class]) return nil;
    NSString *title=OLabel(row[@"title"],512), *artist=OLabel(row[@"artist"],512);
    NSString *album=OLabel(row[@"album"] ?: @"",512);
    if (!title.length || !artist.length || !album || (!writing && row[@"id"] && !OString(row[@"id"],1024))) return nil;
    NSMutableDictionary *song=[@{@"title":title,@"artist":artist,@"album":album} mutableCopy];
    if (row[@"album_artist"]) {
        NSString *author=OLabel(row[@"album_artist"],512);
        if (!author) return nil;
        song[@"album_artist"]=author;
    }
    if (row[@"bpm"] && (!ONumber(row[@"bpm"],999) || OBoolean(row[@"bpm"]))) return nil;
    if (row[@"bpm"]) song[@"bpm"]=row[@"bpm"];
    NSDictionary *caps=@{@"year":@2200,@"number":@65535,@"duration":@4294967295ULL};
    for (NSString *key in caps) {
        if (!row[key]) continue;
        if (writing && [key isEqual:@"duration"]) {
            if (ONumber(row[key],86400)) song[key]=@([row[key] unsignedIntegerValue]);
            continue;
        }
        if (!OInteger(row[key],[caps[key] unsignedIntegerValue])) return nil;
        song[key]=@([row[key] unsignedIntegerValue]);
    }
    for (NSString *key in @[@"genres",@"themes",@"tags",@"profile",@"album_genres",@"album_themes"]) {
        NSArray *values=row[key];
        if (!values) continue;
        if (![values isKindOfClass:NSArray.class] || values.count>128) return nil;
        for (NSString *value in values)
            if (!OString(value,512) || [value lengthOfBytesUsingEncoding:NSUTF8StringEncoding]>512) return nil;
        if ([key isEqual:@"genres"] || [key isEqual:@"tags"]) song[key]=values;
    }
    for (NSString *key in @[@"chords",@"structure"]) {
        id v=row[key];
        if (v && (!OString(v,4096) || [v lengthOfBytesUsingEncoding:NSUTF8StringEncoding]>4096)) return nil;
    }
    for (NSString *key in @[@"album_id",@"apple",@"spotify",@"youtube"]) {
        id v=row[key];
        if ([v isKindOfClass:NSNumber.class] && !OBoolean(v)) v=[v stringValue];
        NSString *pattern=[key isEqual:@"spotify"] ? @"^[A-Za-z0-9_-]{22}$" :
            ([key isEqual:@"youtube"] ? @"^[A-Za-z0-9_-]{11}$" : @"^[0-9]{1,15}$");
        if (OString(v,22) && OMatch(v,pattern) && ![v isEqual:@"0"]) song[key]=v;
    }
    NSString *art=row[@"cover"];
    if (OString(art,512) && ![art containsString:@".."] &&
        OMatch(art,@"^https://is[0-9]+[a-z-]*[.]mzstatic[.]com/image/thumb/[A-Za-z0-9./_%~-]+$"))
        song[@"cover"]=art;
    // No audio, file IDs, listening history, sources or arbitrary URLs cross this boundary.
    if (writing) {
        NSString *catalogID=row[@"id"];
        if (![row[@"local"] boolValue] && OString(catalogID,1024) &&
            ![catalogID hasPrefix:@"file:"] && OMatch(catalogID,@"^[A-Za-z0-9._:-]+$")) {
            song[@"id"]=catalogID;
        } else {
            NSString *portable=[NSString stringWithFormat:@"shared:%@:%@:%@",artist,album,title];
            if (portable.length>1024) return nil;
            song[@"id"]=portable;
        }
        song[@"external"]=@YES;
    }
    return song;
}
static NSDictionary *OFileMap(id value, BOOL writing) {
    if (![value isKindOfClass:NSDictionary.class] || !OBoolean(value[@"orbit"]) ||
        !OString(value[@"name"],240)) return nil;
    NSArray *tracks=value[@"tracks"], *scores=value[@"scores"], *weights=value[@"weights"];
    if (![tracks isKindOfClass:NSArray.class] || tracks.count<1 || tracks.count>1000 ||
        ![scores isKindOfClass:NSArray.class] || scores.count!=tracks.count ||
        ![weights isKindOfClass:NSArray.class] || weights.count!=8) return nil;
    NSMutableArray *cleanWeights=[NSMutableArray array];
    for (id w in weights) {
        if (!OInteger(w,100)) return nil;
        [cleanWeights addObject:@([w integerValue])];
    }
    for (id n in scores) if (OBoolean(n) || !ONumber(n,100.000001)) return nil;
    NSMutableArray *songs=[NSMutableArray array];
    for (id t in tracks) {
        NSDictionary *song=OFileTrack(t,writing);
        if (!song) return nil;
        [songs addObject:song];
    }
    return @{@"name":value[@"name"],@"tracks":songs,@"scores":scores,@"weights":cleanWeights,@"orbit":value[@"orbit"]};
}
static NSData *OFileEncode(NSString *name, BOOL personal, NSArray *items, NSArray *weights) {
    if (!name || !weights || !items.count || items.count>1000) return nil;
    NSMutableArray *scores=[NSMutableArray array];
    for (NSDictionary *item in items)
        [scores addObject:item[@"score"] ?: (personal ? @0 : @100)];
    NSDictionary *doc=OFileMap(@{@"name":name,@"tracks":items,@"scores":scores,@"weights":weights,@"orbit":@(personal)},YES);
    if (!doc) return nil;
    NSData *bytes=[NSJSONSerialization dataWithJSONObject:doc options:0 error:nil];
    return bytes.length<=OFileLimit ? bytes : nil;
}
static NSDictionary *OFileDecode(NSData *data) {
    if (!data.length || data.length>OFileLimit) return nil;
    return OFileMap([NSJSONSerialization JSONObjectWithData:data options:0 error:nil],NO);
}
// Match by title, artist and edition against the *receiving* catalog. Reading
// a .sonexo file never runs the player, changes weights or bookmarks a song.
static NSString *OTrackKey(NSDictionary *song, BOOL includeAlbum) {
    NSString *album=[song[@"album_id"] description] ?: @"";
    if (!includeAlbum || [album isEqual:@"0"]) album=@"";
    return [NSString stringWithFormat:@"%@\n%@\n%@",[song[@"title"] lowercaseString],[song[@"artist"] lowercaseString],album];
}
static NSDictionary *OFileResolve(NSDictionary *doc, NSArray *catalog) {
    NSMutableDictionary *byAlbum=[NSMutableDictionary dictionary], *byName=[NSMutableDictionary dictionary];
    for (NSDictionary *t in catalog) {
        if ([t[@"local"] boolValue] || !t[@"id"]) continue;
        byAlbum[OTrackKey(t,YES)]=t[@"id"];
        byName[OTrackKey(t,NO)]=t[@"id"];
    }
    NSMutableArray *ids=[NSMutableArray array];
    for (NSDictionary *song in doc[@"tracks"]) {
        NSString *track=byAlbum[OTrackKey(song,YES)] ?: byAlbum[OTrackKey(song,NO)];
        if (!track && !song[@"album_id"]) track=byName[OTrackKey(song,NO)];
        if (!track) return nil;
        [ids addObject:track];
    }
    NSMutableDictionary *map=[doc mutableCopy]; map[@"tracks"]=ids;
    return OValid(map) ? map : nil;
}

// Dedicated, bounded connection for explicit link lookups. Never redirect off-host.
@interface SXOrbitRequest : NSObject <NSURLSessionDataDelegate>
@property(nonatomic,strong) NSMutableData *bytes;
@property(nonatomic) NSUInteger limit;
@property(nonatomic,copy) void (^finish)(NSData *);
@end
@implementation SXOrbitRequest
- (void)URLSession:(NSURLSession *)s task:(NSURLSessionTask *)task willPerformHTTPRedirection:(NSHTTPURLResponse *)response
        newRequest:(NSURLRequest *)request completionHandler:(void (^)(NSURLRequest *))done { done(nil); }
- (void)URLSession:(NSURLSession *)s dataTask:(NSURLSessionDataTask *)task didReceiveResponse:(NSURLResponse *)response
 completionHandler:(void (^)(NSURLSessionResponseDisposition))done {
    BOOL ok = [response isKindOfClass:NSHTTPURLResponse.class] && [(NSHTTPURLResponse *)response statusCode] == 200 &&
      response.expectedContentLength <= (long long)self.limit;
    done(ok ? NSURLSessionResponseAllow : NSURLSessionResponseCancel);
}
- (void)URLSession:(NSURLSession *)s dataTask:(NSURLSessionDataTask *)task didReceiveData:(NSData *)d {
    if (self.bytes.length+d.length>self.limit) { self.bytes=nil; [task cancel]; }
    else [self.bytes appendData:d];
}
- (void)URLSession:(NSURLSession *)s task:(NSURLSessionTask *)task didCompleteWithError:(NSError *)error {
    if (self.finish) self.finish(error ? nil : self.bytes);
    self.finish=nil; [s finishTasksAndInvalidate];
}
@end
static NSURLSessionDataTask *OGet(NSURL *url, NSUInteger max, void (^callback)(NSData *)) {
    if ([SXCall(@"options",nil)[@"offline"] boolValue]) { callback(nil); return nil; }
    SXOrbitRequest *delegate=[SXOrbitRequest new];
    delegate.finish=callback; delegate.limit=max; delegate.bytes=[NSMutableData data];
    NSURLSessionConfiguration *cfg=NSURLSessionConfiguration.ephemeralSessionConfiguration;
    cfg.timeoutIntervalForResource=15; cfg.HTTPShouldSetCookies=NO;
    NSURLSession *session = [NSURLSession sessionWithConfiguration:cfg delegate:delegate delegateQueue:NSOperationQueue.mainQueue];
    NSURLSessionDataTask *task=[session dataTaskWithURL:url];
    [task resume]; return task;
}
static id OJSON(NSData *data) {
    if (!data.length) return nil;
    return [NSJSONSerialization JSONObjectWithData:data options:0 error:nil];
}
static void ODecode(NSString *link, BOOL allowShort, void (^finish)(id)) {
    if (!OString(link,21000)) { finish(nil); return; }
    NSString *code = link;
    if (![link hasPrefix:@"#g="] && !OMatch(link,@"^g[A-Za-z0-9_-]{12}$")) {
        NSURLComponents *url=[NSURLComponents componentsWithString:link];
        if (![url.scheme.lowercaseString isEqual:@"https"] || url.user || url.password || url.port) { finish(nil); return; }
        NSString *host=url.host.lowercaseString;
        code=[url.path stringByTrimmingCharactersInSet:[NSCharacterSet characterSetWithCharactersInString:@"/"]];
        if (allowShort && [host isEqual:@"is.gd"] && !url.query && !url.fragment && OMatch(code,@"^[A-Za-z0-9_]{1,30}$")) {
            OGet([NSURL URLWithString:[@"https://is.gd/forward.php?format=json&shorturl=" stringByAppendingString:code]],
                 32768,^(NSData *bytes) {
                id answer=OJSON(bytes);
                if ([answer isKindOfClass:NSDictionary.class]) ODecode(answer[@"url"],NO,finish);
                else finish(nil);
            });
            return;
        }
        if (![host isEqual:@"www.sonexo.app"] && ![host isEqual:@"sonexo.app"]) { finish(nil); return; }
        if ([url.fragment hasPrefix:@"g="]) code=[@"#" stringByAppendingString:url.fragment];
    }
    if ([code hasPrefix:@"#g="]) {
        NSString *s = [code substringFromIndex:3];
        if (s.length > 20000 || !OMatch(s,@"^[A-Za-z0-9_-]+$")) { finish(nil); return; }
        s=[[s stringByReplacingOccurrencesOfString:@"-" withString:@"+"] stringByReplacingOccurrencesOfString:@"_" withString:@"/"];
        while (s.length % 4) s=[s stringByAppendingString:@"="];
        finish(OJSON([[NSData alloc] initWithBase64EncodedString:s options:0]));
    } else if (OMatch(code,@"^g[A-Za-z0-9_-]{12}$")) {
        OGet([NSURL URLWithString:[@"https://www.sonexo.app/" stringByAppendingString:code]], 4*1024*1024, ^(NSData *page) {
            NSString *html=[[NSString alloc] initWithData:page ?: NSData.data encoding:NSUTF8StringEncoding];
            NSString *tag=[NSString stringWithFormat:@"<script type=\"application/json\" id=\"sharedGalaxy\" data-code=\"%@\">",code];
            NSRange start=[(html ?: @"") rangeOfString:tag];
            if (start.location!=NSNotFound) {
                NSString *tail=[html substringFromIndex:NSMaxRange(start)];
                NSRange end=[tail rangeOfString:@"</script>"];
                if (end.location!=NSNotFound) { finish(OJSON([[tail substringToIndex:end.location] dataUsingEncoding:NSUTF8StringEncoding])); return; }
            }
            OGet([NSURL URLWithString:[@"https://www.sonexo.app/api/galaxy?id=" stringByAppendingString:code]],
                 4*1024*1024,^(NSData *d) {
                id response=OJSON(d);
                finish([response isKindOfClass:NSDictionary.class] ? response[@"data"] : nil);
            });
        });
    } else finish(nil);
}

void SXOrbitArt(NSString *url, void (^completion)(UIImage *)) {
    static NSCache *cache;
    static NSMutableDictionary<NSString *, NSMutableArray *> *pending;
    if (!cache) {
        cache=[NSCache new]; cache.countLimit=80; cache.totalCostLimit=20*1024*1024;
        pending=[NSMutableDictionary dictionary];
    }
    if (!OString(url,1024)) { completion(nil); return; }
    NSURLComponents *parts=[NSURLComponents componentsWithString:url];
    if (![parts.host.lowercaseString hasSuffix:@".mzstatic.com"] || ![parts.path hasPrefix:@"/image/thumb/"] ||
        ![parts.scheme.lowercaseString isEqual:@"https"] || parts.port || parts.user || parts.password || !parts.URL) {
        completion(nil); return;
    }
    UIImage *image=[cache objectForKey:url];
    if (image) { completion(image); return; }
    if ([SXCall(@"options",nil)[@"offline"] boolValue]) { completion(nil); return; }
    if (pending[url]) { [pending[url] addObject:[completion copy]]; return; }
    if (pending.count>=48) { completion(nil); return; }
    pending[url]=[NSMutableArray arrayWithObject:[completion copy]];
    OGet(parts.URL, 2*1024*1024, ^(NSData *data) {
        dispatch_async(dispatch_get_global_queue(QOS_CLASS_USER_INITIATED,0), ^{
            UIImage *source=data.length ? [UIImage imageWithData:data] : nil;
            UIImage *small=[source imageByPreparingThumbnailOfSize:CGSizeMake(440,440)];
            dispatch_async(dispatch_get_main_queue(), ^{
                if (small) [cache setObject:small forKey:url cost:(NSUInteger)(small.size.width*small.size.height*4)];
                NSArray *waiting=pending[url];
                [pending removeObjectForKey:url];
                for (void (^done)(UIImage *) in waiting) done(small);
            });
        });
    });
}

static CGRect ODisc(CGPoint p, CGFloat r) { return CGRectMake(p.x-r,p.y-r,2*r,2*r); }
static void ODot(CGContextRef c, CGPoint p, CGFloat r, UIColor *color) {
    CGContextSetFillColorWithColor(c,color.CGColor); CGContextFillEllipseInRect(c,ODisc(p,r));
}
static void OCurve(CGContextRef c, CGPoint a, CGPoint b, double f, UIColor *color, double pulse) {
    CGPoint k=CGPointMake((a.x+b.x)/2+(b.y-a.y)*f,(a.y+b.y)/2-(b.x-a.x)*f);
    CGContextSetStrokeColorWithColor(c,color.CGColor);
    CGContextMoveToPoint(c,a.x,a.y); CGContextAddQuadCurveToPoint(c,k.x,k.y,b.x,b.y); CGContextStrokePath(c);
    if (pulse<0) return;
    double v=1-pulse;
    CGPoint p=CGPointMake(v*v*a.x+2*v*pulse*k.x+pulse*pulse*b.x,v*v*a.y+2*v*pulse*k.y+pulse*pulse*b.y);
    ODot(c,p,6,[color colorWithAlphaComponent:0.14]); ODot(c,p,2,[color colorWithAlphaComponent:1]);
}

@interface SXOrbitalView : UIView
@property(nonatomic,copy) NSArray<NSDictionary *> *tracks;
@property(nonatomic,strong) NSMutableDictionary *art;
@property(nonatomic,strong) NSMutableArray<NSValue *> *targets;
@property(nonatomic,copy) void (^selectPlanet)(NSUInteger);
@property(nonatomic,copy) NSString *nowPlaying;
@property(nonatomic) BOOL personal, playing, paused, flat;
@property(nonatomic) CGFloat zoom, yaw;
@property(nonatomic) double phase;
@end

@implementation SXOrbitalView
- (instancetype)initWithFrame:(CGRect)frame {
    self=[super initWithFrame:frame];
    if (self) {
        self.zoom=1; self.clipsToBounds=YES; self.backgroundColor=SXInk(0x090d1c,1);
        self.layer.cornerRadius=22; self.targets=[NSMutableArray array];
        self.art=[NSMutableDictionary dictionary];
        [self addGestureRecognizer:[[UITapGestureRecognizer alloc] initWithTarget:self action:@selector(tap:)]];
        [self addGestureRecognizer:[[UIPinchGestureRecognizer alloc] initWithTarget:self action:@selector(pinch:)]];
        [self addGestureRecognizer:[[UIPanGestureRecognizer alloc] initWithTarget:self action:@selector(turn:)]];
        // The adjacent list exposes each planet as a regular, stationary VoiceOver target.
        self.isAccessibilityElement=NO;
    }
    return self;
}
- (void)tap:(UITapGestureRecognizer *)g {
    CGPoint p=[g locationInView:self];
    CGFloat distance=MAX(27,MIN(self.bounds.size.width,self.bounds.size.height)*0.085);
    NSUInteger found=NSNotFound;
    for (NSUInteger i=0;i<self.targets.count;i++) {
        CGPoint q=self.targets[i].CGPointValue;
        CGFloat d=hypot(p.x-q.x,p.y-q.y);
        if (d<distance) { found=i; distance=d; }
    }
    if (found!=NSNotFound && found<self.tracks.count) self.selectPlanet(found);
    else { self.zoom=1; self.yaw=0; [self setNeedsDisplay]; }
}
- (void)turn:(UIPanGestureRecognizer *)g {
    self.yaw += [g translationInView:self].x * 0.011;
    [g setTranslation:CGPointZero inView:self]; [self setNeedsDisplay];
}
- (void)pinch:(UIPinchGestureRecognizer *)g {
    self.zoom=fmin(2,fmax(0.68,self.zoom*g.scale)); g.scale=1; [self setNeedsDisplay];
}
- (void)refreshArt {
    [self.art removeAllObjects]; [self.targets removeAllObjects];
    __weak SXOrbitalView *weak=self;
    for (NSDictionary *song in self.tracks) {
        NSString *url=song[@"cover"];
        SXOrbitArt(url,^(UIImage *cover) {
            if (cover) { weak.art[url]=cover; [weak setNeedsDisplay]; }
        });
    }
    [self setNeedsDisplay];
}
- (void)drawRect:(CGRect)dirty {
    CGContextRef c=UIGraphicsGetCurrentContext();
    CGFloat w=self.bounds.size.width, h=self.bounds.size.height, span=MIN(w,h);
    if (!self.tracks.count || span<48) return;
    [self.targets removeAllObjects];
    CGPoint origin=CGPointMake(w/2,h/2);
    double t=self.phase;
    BOOL animated=!self.paused && !UIAccessibilityIsReduceMotionEnabled();
    CGFloat tilt=self.flat ? 1 : 0.91+0.085*sin(0.24*t);
    CGFloat shear=self.flat ? 0 : 0.095*sin(0.19*t);
    CGFloat radius=MIN(43,MAX(14,span*0.063))*sqrt(self.zoom);
    double xBase=MAX(10,w*0.48-radius-7)*self.zoom, yBase=MAX(10,h*0.48-radius-7)*self.zoom*tilt;
    CGFloat core=MIN(72,MAX(23,span*0.113))*sqrt(self.zoom);
    NSUInteger n=self.tracks.count, first=self.personal ? 0 : 1, orbitCount=n-first;
    // Deterministic starfield anchored to the viewport, independent of the camera.
    uint32_t seed=5321;
    for (NSUInteger i=0;i<MIN(440,w*h/690);i++) {
        seed=1664525*seed+1013904223; double x=(double)seed/UINT32_MAX;
        seed=1664525*seed+1013904223; double y=(double)seed/UINT32_MAX;
        ODot(c,CGPointMake(x*w,y*h),0.32+x*0.62,SXInk(0xc6dcff,0.15+y*0.45));
    }
    CGContextSetLineWidth(c,0.8);
    if (!self.personal) [self.targets addObject:[NSValue valueWithCGPoint:origin]];
    for (NSUInteger j=0;j<orbitCount;j++) {
        double f=self.personal ? 0.64+0.36*(double)((j*5)%orbitCount)/MAX(1.0,orbitCount-1.0) : 0.96;
        if (self.personal && orbitCount<4) f=0.97;
        double a=self.yaw - 0.082*t - M_PI_2 + j*2*M_PI/orbitCount + 0.024*sin(t*0.4+j);
        CGFloat rx=xBase*f, ry=yBase*f;
        CGPoint p=CGPointMake(origin.x+rx*(cos(a)+shear*sin(a)),origin.y+ry*sin(a));
        [self.targets addObject:[NSValue valueWithCGPoint:p]];
        if (self.personal || !j) {
            CGContextSaveGState(c);
            CGContextTranslateCTM(c,origin.x,origin.y);
            CGContextConcatCTM(c,CGAffineTransformMake(1,0,shear*rx/ry,1,0,0));
            CGContextSetStrokeColorWithColor(c,SXInk(0xa8bcff,self.personal?0.11:0.32).CGColor);
            CGContextStrokeEllipseInRect(c,CGRectMake(-rx,-ry,2*rx,2*ry)); CGContextRestoreGState(c);
        }
    }
    for (NSUInteger j=first;j<n;j++) {
        CGPoint p=self.targets[j].CGPointValue;
        BOOL live=[self.tracks[j][@"id"] isEqual:self.nowPlaying];
        OCurve(c,origin,p,0.25,SXInk(live?0x52e3d8:0xffcb67,live?0.98:0.48),
               animated && (live || j<4) ? fmod(t*0.17+j*0.237,1) : -1);
        if (self.personal) {
            NSDictionary *a=self.tracks[j];
            for (NSUInteger k=0;k<j;k++) {
                NSDictionary *b=self.tracks[k];
                if ([a[@"artist"] isEqual:b[@"artist"]] ||
                    ([a[@"album"] length] && [a[@"album"] isEqual:b[@"album"]]))
                    OCurve(c,p,self.targets[k].CGPointValue,0.34,SXInk(0x51aeff,0.56),-1);
            }
        }
    }
    for (int i=15;i>0;i--) ODot(c,origin,core*(1+i*0.09),SXInk(0xffac47,0.026));
    if (self.personal) {
        ODot(c,origin,core*0.83,SXInk(0xffad51,1)); ODot(c,origin,core*0.74,SXInk(0xffdb83,1));
        ODot(c,origin,core*0.60,SXInk(0xffedbd,1));
        UIImage *sun=[UIImage systemImageNamed:@"sparkles"];
        [[sun imageWithTintColor:SXInk(0x9b5618,1)] drawInRect:ODisc(origin,core*0.38)];
    }
    for (NSUInteger i=0;i<n;i++) {
        NSDictionary *song=self.tracks[i];
        BOOL live=[song[@"id"] isEqual:self.nowPlaying], central=!self.personal && i==0;
        CGPoint p=self.targets[i].CGPointValue;
        CGFloat r=central ? core : radius*(0.91+0.16*p.y/h);
        if (self.personal && [song[@"plays"] integerValue]>0) {
            CGContextSaveGState(c); CGContextTranslateCTM(c,p.x,p.y); CGContextRotateCTM(c,0.65*sin(i+0.1*t));
            CGRect ring=CGRectMake(-r*1.47,-r*0.7,r*2.94,r*1.4);
            CGContextSetStrokeColorWithColor(c,SXInk(0xb5d3ff,0.6).CGColor);
            CGContextStrokeEllipseInRect(c,ring);
            NSInteger moons=MIN(4,1+[song[@"plays"] integerValue]/4);
            for (NSInteger m=0;m<moons;m++) {
                CGFloat a=t*0.56+m*2*M_PI/moons;
                ODot(c,CGPointMake(r*1.47*cos(a),r*0.7*sin(a)),2.6,SXInk(0xcce4ff,1));
            }
            CGContextRestoreGState(c);
        }
        ODot(c,p,r+2,SXInk(live?0x52e3d8:(central?0xffcf74:0x768cbe),1));
        ODot(c,p,r,SXInk(0x1a284a,1));
        UIImage *cover=self.art[song[@"cover"] ?: @""];
        if (cover) {
            CGContextSaveGState(c); CGContextAddEllipseInRect(c,ODisc(p,r)); CGContextClip(c);
            [cover drawInRect:ODisc(p,r)]; CGContextRestoreGState(c);
        } else {
            UIImage *icon=[UIImage systemImageNamed:@"music.note"];
            [[icon imageWithTintColor:SXInk(0xbed8ff,1)] drawInRect:ODisc(p,r*0.45)];
        }
        if (live && self.playing) {
            CGPoint marker=CGPointMake(p.x+r*0.67,p.y+r*0.67);
            ODot(c,marker,9,SXInk(0x52e3d8,1));
            [[[UIImage systemImageNamed:@"waveform"] imageWithTintColor:SXInk(0x090d1c,1)] drawInRect:ODisc(marker,6)];
        }
        if (span>270 && (i<8 || live || self.zoom>1.1)) {
            NSMutableParagraphStyle *style=[NSMutableParagraphStyle new];
            style.alignment=NSTextAlignmentCenter; style.lineBreakMode=NSLineBreakByTruncatingTail;
            CGFloat width=MIN(118,w*0.25);
            CGRect frame=CGRectMake(MAX(1,MIN(w-width,p.x-width/2)),MIN(h-17,p.y+r+5),width,17);
            [song[@"title"] drawInRect:frame withAttributes:@{NSFontAttributeName:[UIFont systemFontOfSize:11 weight:UIFontWeightSemibold],
                NSForegroundColorAttributeName:SXInk(live?0x52e3d8:0xeef3ff,1), NSParagraphStyleAttributeName:style}];
        }
    }
}
@end

@interface SXOrbitController : UIViewController <UITableViewDataSource,UITableViewDelegate,UIDocumentPickerDelegate>
@property(nonatomic,strong) NSURL *exportFolder;
@property(nonatomic,weak) UIDocumentPickerViewController *exportPicker;
- (void)openMap;
- (void)exportMap;
@property(nonatomic,strong) SXOrbitalView *sky;
@property(nonatomic,strong) UITableView *list;
@property(nonatomic,strong) UISegmentedControl *modes;
@property(nonatomic,strong) UILabel *caption;
@property(nonatomic,strong) CADisplayLink *clock;
@property(nonatomic) CFTimeInterval lastFrame, lastRefresh;
@property(nonatomic,copy) NSArray<NSDictionary *> *items;
@property(nonatomic,copy) NSDictionary *snapshot;
@property(nonatomic,copy) NSArray *weights;
@property(nonatomic,copy) NSString *titleText;
@property(nonatomic) BOOL personal;
@property(nonatomic) NSUInteger page;
@property(nonatomic) NSUInteger request;
@end

@implementation SXOrbitController
- (void)viewDidLoad {
    [super viewDidLoad];
    self.title=@"Mi órbita";
    self.overrideUserInterfaceStyle=UIUserInterfaceStyleDark;
    self.view.backgroundColor=SXInk(0x0c1021,1);
    self.view.tintColor=SXInk(0x52e3d8,1);
    self.navigationController.navigationBar.tintColor=self.view.tintColor;
    self.navigationItem.leftBarButtonItem=[[UIBarButtonItem alloc] initWithTitle:@"Listo" style:UIBarButtonItemStyleDone target:self action:@selector(close)];
    self.modes=[[UISegmentedControl alloc] initWithItems:@[@"Mi órbita",@"Canción",@"Galaxias"]];
    self.modes.selectedSegmentIndex=0;
    self.modes.selectedSegmentTintColor=SXInk(0x253b53,1);
    [self.modes addTarget:self action:@selector(switchMode) forControlEvents:UIControlEventValueChanged];
    self.sky=[[SXOrbitalView alloc] initWithFrame:CGRectZero];
    __weak SXOrbitController *weak=self;
    self.sky.selectPlanet=^(NSUInteger index){ [weak playAtIndex:index + weak.page*12]; };
    self.caption=[UILabel new]; self.caption.textColor=SXInk(0xb2c2dc,1);
    self.caption.font=[UIFont preferredFontForTextStyle:UIFontTextStyleFootnote];
    self.caption.adjustsFontForContentSizeCategory=YES;
    self.list=[[UITableView alloc] initWithFrame:CGRectZero style:UITableViewStylePlain];
    self.list.dataSource=self; self.list.delegate=self; self.list.rowHeight=UITableViewAutomaticDimension;
    self.list.estimatedRowHeight=65;
    self.list.backgroundColor=UIColor.clearColor; self.list.separatorColor=SXInk(0x52688a,0.28);
    self.list.tintColor=self.view.tintColor;
    for (UIView *v in @[self.modes,self.sky,self.caption,self.list]) [self.view addSubview:v];
    [self switchMode];
}
- (void)viewDidLayoutSubviews {
    [super viewDidLayoutSubviews];
    CGRect r=CGRectInset(self.view.safeAreaLayoutGuide.layoutFrame,12,4);
    CGFloat w=r.size.width,h=r.size.height;
    self.modes.frame=CGRectMake(r.origin.x,r.origin.y,w,34);
    CGFloat top=r.origin.y+44, remain=MAX(0,h-44);
    BOOL split=w>640 || (w>450 && remain<350);
    CGFloat field=split ? 0.57*w : w;
    CGFloat height=split ? remain : MIN(field*1.16,remain*0.59);
    CGFloat listX=r.origin.x+(split?field+12:0), listY=top+(split?0:height+5);
    CGFloat listW=MAX(0,CGRectGetMaxX(r)-listX);
    self.sky.frame=CGRectMake(r.origin.x,top,field,height);
    self.caption.frame=CGRectMake(listX+5,listY,MAX(0,listW-10),30);
    self.list.frame=CGRectMake(listX,listY+31,listW,MAX(0,CGRectGetMaxY(r)-listY-31));
    [self.sky setNeedsDisplay];
}
- (void)viewDidAppear:(BOOL)animated {
    [super viewDidAppear:animated];
    [self.clock invalidate]; self.lastFrame=0;
    self.clock=[CADisplayLink displayLinkWithTarget:self selector:@selector(frame:)];
    self.clock.preferredFramesPerSecond=30;
    [self.clock addToRunLoop:NSRunLoop.mainRunLoop forMode:NSRunLoopCommonModes];
}
- (void)viewDidDisappear:(BOOL)animated {
    [super viewDidDisappear:animated];
    [self.clock invalidate]; self.clock=nil;
}
- (void)frame:(CADisplayLink *)clock {
    if (clock.timestamp-self.lastRefresh>0.7) {
        self.lastRefresh=clock.timestamp;
        NSDictionary *track=SXTrack();
        self.sky.playing=[track[@"playing"] boolValue];
        if (![self.sky.nowPlaying isEqual:track[@"id"]]) {
            self.sky.nowPlaying=track[@"id"];
            if (self.modes.selectedSegmentIndex==1) [self switchMode];
            else [self.list reloadData];
        }
        [self.sky setNeedsDisplay];
    }
    if (self.lastFrame>0 && !self.sky.paused && !UIAccessibilityIsReduceMotionEnabled() && !self.presentedViewController) {
        self.sky.phase+=MIN(0.08,clock.timestamp-self.lastFrame);
        [self.sky setNeedsDisplay];
    }
    self.lastFrame=clock.timestamp;
}
- (void)close { self.request++; [self dismissViewControllerAnimated:YES completion:nil]; }
- (void)message:(NSString *)title body:(NSString *)body {
    if (!self.view.window || self.presentedViewController) return;
    UIAlertController *alert=[UIAlertController alertControllerWithTitle:title message:body preferredStyle:UIAlertControllerStyleAlert];
    [alert addAction:[UIAlertAction actionWithTitle:@"Entendido" style:UIAlertActionStyleCancel handler:nil]];
    [self presentViewController:alert animated:YES completion:nil];
}
- (void)switchMode {
    self.request++;
    NSInteger mode=self.modes.selectedSegmentIndex;
    if (mode==2) {
        NSArray *maps=SXGalaxies();
        if (!maps.count) {
            self.modes.selectedSegmentIndex=self.snapshot?2:(self.personal?0:1);
            [self message:@"Aún no tienes galaxias" body:@"Abre el menú y toca Guardar galaxia para conservar tu primer mapa."];
            return;
        }
        [self loadMap:maps.lastObject];
        [self chooseMap];
        return;
    }
    self.snapshot=nil; self.personal=mode==0; self.weights=SXWeights();
    NSDictionary *now=SXTrack();
    self.sky.nowPlaying=now[@"id"];
    NSMutableArray *tracks=[NSMutableArray array];
    if (self.personal) {
        for (NSDictionary *song in SXTracks()) {
            if ([song[@"saved"] boolValue] || [song[@"liked"] boolValue] || [song[@"plays"] integerValue]>0)
                [tracks addObject:song];
        }
        [tracks sortUsingComparator:^NSComparisonResult(NSDictionary *a, NSDictionary *b) {
            NSInteger left=[a[@"plays"] integerValue], right=[b[@"plays"] integerValue];
            if (left!=right) return left>right ? NSOrderedAscending : NSOrderedDescending;
            return [a[@"title"] localizedCaseInsensitiveCompare:b[@"title"]];
        }];
    } else {
        if (now[@"id"]) [tracks addObject:now];
        for (NSDictionary *song in SXNeighbors()) if (song[@"id"] && ![song[@"id"] isEqual:now[@"id"]]) [tracks addObject:song];
    }
    if (!tracks.count && now[@"id"]) [tracks addObject:now];
    self.titleText=self.personal ? @"Mi órbita" : (now[@"title"] ?: @"Canción");
    self.items=tracks; self.page=0;
    [self refresh];
}
- (void)loadMap:(NSDictionary *)map {
    NSMutableDictionary *catalog=[NSMutableDictionary dictionary];
    for (NSDictionary *track in SXTracks()) if (track[@"id"]) catalog[track[@"id"]]=track;
    NSMutableArray *tracks=[NSMutableArray array];
    NSArray *ids=map[@"tracks"], *scores=map[@"scores"];
    for (NSUInteger i=0;i<ids.count;i++) {
        NSMutableDictionary *track=[catalog[ids[i]] mutableCopy];
        if (!track) {
            if (!i && ![map[@"orbit"] boolValue]) break;
            continue;
        }
        track[@"score"]=scores[i]; [tracks addObject:track];
    }
    self.snapshot=map; self.items=tracks; self.personal=[map[@"orbit"] boolValue];
    self.weights=map[@"weights"]; self.titleText=map[@"name"]; self.page=0;
    self.modes.selectedSegmentIndex=2; [self refresh];
}
- (void)refresh {
    self.title=self.titleText;
    NSUInteger count=self.items.count;
    if (self.page*12>=count) self.page=0;
    NSUInteger start=self.page*12, end=MIN(start+12,count);
    self.sky.personal=self.personal;
    self.sky.tracks=[self.items subarrayWithRange:NSMakeRange(start,end-start)];
    [self.sky refreshArt]; [self.list reloadData];
    self.caption.text=count ? [NSString stringWithFormat:@"%lu–%lu de %lu  ·  Toca para reproducir",
        (unsigned long)(start+1),(unsigned long)end,(unsigned long)count] : @"Faltan pistas de este mapa en el dispositivo";
    [self updateActions];
}
- (void)updateActions {
    __weak SXOrbitController *weak=self;
    NSMutableArray<UIMenuElement *> *actions=[NSMutableArray array];
    void (^add)(NSString *,NSString *,void (^)(SXOrbitController *))=^(NSString *title, NSString *symbol, void (^block)(SXOrbitController *)){
        [actions addObject:[UIAction actionWithTitle:title image:[UIImage systemImageNamed:symbol] identifier:nil handler:^(UIAction *action) {
            SXOrbitController *host=weak;
            if (host) block(host);
        }]];
    };
    if (self.items.count) {
        add(@"Guardar galaxia",@"square.and.arrow.down",^(SXOrbitController *s){ [s saveSnapshot]; });
        add(@"Compartir enlace",@"square.and.arrow.up",^(SXOrbitController *s){ [s share:NO]; });
        add(@"Exportar archivo .sonexo",@"doc.badge.arrow.up",^(SXOrbitController *s){ [s exportMap]; });
        if (![SXCall(@"options",nil)[@"offline"] boolValue]) add(@"Compartir enlace corto con is.gd",@"link",^(SXOrbitController *s){ [s share:YES]; });
    }
    add(@"Abrir archivo .sonexo",@"doc.badge.plus",^(SXOrbitController *s){ [s openMap]; });
    add(@"Abrir enlace de Sonexo",@"link.badge.plus",^(SXOrbitController *s){ [s paste]; });
    if (SXGalaxies().count) add(@"Ver galaxias guardadas",@"square.stack",^(SXOrbitController *s){ [s chooseMap]; });
    if (self.items.count>12) add(@"Siguientes planetas",@"arrow.right.circle",^(SXOrbitController *s){
        s.page=(s.page+1)%((s.items.count+11)/12); [s refresh];
        [s.list scrollToRowAtIndexPath:[NSIndexPath indexPathForRow:s.page*12 inSection:0] atScrollPosition:UITableViewScrollPositionTop animated:YES];
    });
    add(self.sky.paused?@"Reanudar giro":@"Pausar giro",self.sky.paused?@"play":@"pause",^(SXOrbitController *s){
        s.sky.paused=!s.sky.paused; [s.sky setNeedsDisplay]; [s updateActions];
    });
    add(self.sky.flat?@"Inclinar órbita":@"Vista plana",@"rotate.3d",^(SXOrbitController *s){
        s.sky.flat=!s.sky.flat; [s.sky setNeedsDisplay]; [s updateActions];
    });
    if (self.snapshot && !self.personal && self.weights.count==8 && ![self.weights isEqual:SXWeights()]) {
        add(@"Usar estos pesos de afinidad",@"slider.horizontal.3",^(SXOrbitController *s){
            SXSetWeights(s.weights);
            s.caption.text=@"Pesos aplicados al mapa de canciones"; [s updateActions];
        });
    }
    if (self.snapshot && [SXGalaxies() containsObject:self.snapshot]) {
        add(@"Eliminar galaxia",@"trash",^(SXOrbitController *s){ [s deleteMap]; });
        ((UIAction *)actions.lastObject).attributes=UIMenuElementAttributesDestructive;
    }
    UIBarButtonItem *button=[[UIBarButtonItem alloc] initWithImage:[UIImage systemImageNamed:@"ellipsis.circle"]
                                                             menu:[UIMenu menuWithTitle:@"" children:actions]];
    button.accessibilityLabel=@"Opciones de la órbita";
    self.navigationItem.rightBarButtonItem=button;
}
- (void)chooseMap {
    UIAlertController *sheet=[UIAlertController alertControllerWithTitle:@"Galaxias guardadas" message:nil preferredStyle:UIAlertControllerStyleActionSheet];
    for (NSDictionary *map in SXGalaxies().reverseObjectEnumerator) {
        NSString *title=[NSString stringWithFormat:@"%@ · %lu",map[@"name"],(unsigned long)[map[@"tracks"] count]];
        [sheet addAction:[UIAlertAction actionWithTitle:title style:UIAlertActionStyleDefault handler:^(UIAlertAction *action){ [self loadMap:map]; }]];
    }
    [sheet addAction:[UIAlertAction actionWithTitle:@"Cancelar" style:UIAlertActionStyleCancel handler:nil]];
    sheet.popoverPresentationController.barButtonItem=self.navigationItem.rightBarButtonItem;
    [self presentViewController:sheet animated:YES completion:nil];
}
- (void)deleteMap {
    UIAlertController *alert=[UIAlertController alertControllerWithTitle:@"¿Eliminar esta galaxia?" message:@"Tus canciones se conservarán." preferredStyle:UIAlertControllerStyleAlert];
    [alert addAction:[UIAlertAction actionWithTitle:@"Cancelar" style:UIAlertActionStyleCancel handler:nil]];
    [alert addAction:[UIAlertAction actionWithTitle:@"Eliminar" style:UIAlertActionStyleDestructive handler:^(UIAlertAction *action){
        NSMutableArray *maps=SXGalaxies().mutableCopy;
        [maps removeObject:self.snapshot]; [NSUserDefaults.standardUserDefaults setObject:maps forKey:OStore];
        self.modes.selectedSegmentIndex=0; [self switchMode];
    }]];
    [self presentViewController:alert animated:YES completion:nil];
}
- (void)saveSnapshot {
    if (self.items.count>1000) { [self message:@"Mapa demasiado grande" body:@"Una galaxia admite hasta 1,000 pistas."]; return; }
    UIAlertController *alert=[UIAlertController alertControllerWithTitle:@"Guardar galaxia" message:@"El mapa conservará las canciones y los pesos de afinidad actuales." preferredStyle:UIAlertControllerStyleAlert];
    [alert addTextFieldWithConfigurationHandler:^(UITextField *field){field.text=self.titleText;}];
    __weak UIAlertController *weak=alert;
    [alert addAction:[UIAlertAction actionWithTitle:@"Guardar" style:UIAlertActionStyleDefault handler:^(UIAlertAction *action){
        NSString *name=[weak.textFields.firstObject.text stringByTrimmingCharactersInSet:NSCharacterSet.whitespaceAndNewlineCharacterSet];
        NSMutableArray *scores=[NSMutableArray array], *ids=[NSMutableArray array];
        for (NSDictionary *song in self.items) {
            [ids addObject:song[@"id"]];
            [scores addObject:song[@"score"] ?: (self.personal ? @0 : @100)];
        }
        NSDictionary *map=@{@"name":name ?: @"",@"tracks":ids,@"orbit":@(self.personal),@"scores":scores,@"weights":self.weights ?: @[]};
        if (name.length && SXMergeGalaxies(@[map])) {
            [self loadMap:map]; self.caption.text=@"Galaxia guardada en este dispositivo";
        } else self.caption.text=@"No se guardó. Revisa el nombre o el límite de 256 mapas.";
    }]];
    [alert addAction:[UIAlertAction actionWithTitle:@"Cancelar" style:UIAlertActionStyleCancel handler:nil]];
    [self presentViewController:alert animated:YES completion:nil];
}
- (void)playAtIndex:(NSUInteger)index {
    if (index>=self.items.count) return;
    SXSelect(self.items[index][@"id"]);
    self.sky.nowPlaying=self.items[index][@"id"];
    if (self.modes.selectedSegmentIndex==1) [self switchMode];
    else {
        if (self.page!=index/12) { self.page=index/12; [self refresh]; }
        [self.list reloadData]; [self.sky setNeedsDisplay];
    }
}
- (NSInteger)tableView:(UITableView *)table numberOfRowsInSection:(NSInteger)section { return self.items.count; }
- (UITableViewCell *)tableView:(UITableView *)table cellForRowAtIndexPath:(NSIndexPath *)path {
    UITableViewCell *cell=[table dequeueReusableCellWithIdentifier:@"planet"];
    if (!cell) cell=[[UITableViewCell alloc] initWithStyle:UITableViewCellStyleSubtitle reuseIdentifier:@"planet"];
    NSDictionary *track=self.items[path.row];
    UIListContentConfiguration *row=cell.defaultContentConfiguration;
    row.text=track[@"title"]; row.textProperties.numberOfLines=1;
    row.secondaryText=track[@"artist"];
    if (!self.personal && path.row && track[@"score"])
        row.secondaryText=[NSString stringWithFormat:@"%@  ·  %.1f %%",track[@"artist"],[track[@"score"] doubleValue]];
    row.secondaryTextProperties.color=SXInk(0xb2c2dc,1); row.secondaryTextProperties.numberOfLines=1;
    BOOL live=[track[@"id"] isEqual:self.sky.nowPlaying];
    row.textProperties.color=SXInk(live?0x52e3d8:0xeef3ff,1);
    row.image=[UIImage systemImageNamed:live?@"waveform":@"play.circle"];
    row.imageProperties.tintColor=row.textProperties.color;
    cell.contentConfiguration=row;
    cell.backgroundColor=UIColor.clearColor;
    UIButton *bookmark=[UIButton buttonWithType:UIButtonTypeSystem];
    BOOL saved=[track[@"saved"] boolValue];
    [bookmark setImage:[UIImage systemImageNamed:saved?@"heart.fill":@"heart"] forState:UIControlStateNormal];
    bookmark.accessibilityLabel=[NSString stringWithFormat:@"%@ %@",saved?@"Quitar de guardados":@"Guardar",track[@"title"]];
    bookmark.frame=CGRectMake(0,0,44,44); bookmark.tag=path.row;
    [bookmark addTarget:self action:@selector(bookmark:) forControlEvents:UIControlEventTouchUpInside];
    cell.accessoryView=bookmark;
    return cell;
}
- (void)bookmark:(UIButton *)button {
    NSUInteger i=button.tag; if (i>=self.items.count) return;
    NSMutableDictionary *song=[self.items[i] mutableCopy];
    BOOL save=![song[@"saved"] boolValue];
    SXSave(song[@"id"],save); song[@"saved"]=@(save);
    NSMutableArray *items=self.items.mutableCopy; items[i]=song; self.items=items; [self.list reloadData];
}
- (void)tableView:(UITableView *)list didSelectRowAtIndexPath:(NSIndexPath *)path {
    [list deselectRowAtIndexPath:path animated:YES]; [self playAtIndex:path.row];
}
- (void)openMap {
    // Some providers give .sonexo files a dynamic UTI. Select data, then check
    // the extension, regular-file flag, byte cap and actual map schema.
    UIDocumentPickerViewController *picker=[[UIDocumentPickerViewController alloc]
        initForOpeningContentTypes:@[UTTypeData] asCopy:YES];
    picker.allowsMultipleSelection=NO; picker.delegate=self;
    [self presentViewController:picker animated:YES completion:nil];
}
- (void)clearExport {
    if (self.exportFolder) [NSFileManager.defaultManager removeItemAtURL:self.exportFolder error:nil];
    self.exportFolder=nil; self.exportPicker=nil;
}
- (void)dealloc {
    if (_exportFolder) [NSFileManager.defaultManager removeItemAtURL:_exportFolder error:nil];
}
- (void)exportMap {
    NSData *bytes=OFileEncode(self.titleText,self.personal,self.items,self.weights);
    if (!bytes) {
        [self message:@"No se pudo exportar el mapa" body:@"Comprueba el nombre, los datos de las pistas y los límites de 1,000 canciones y 4 MiB."];
        return;
    }
    [self clearExport];
    NSURL *dir=[NSFileManager.defaultManager.temporaryDirectory URLByAppendingPathComponent:NSUUID.UUID.UUIDString isDirectory:YES];
    NSURL *file=[dir URLByAppendingPathComponent:@"galaxy.sonexo"];
    if (![NSFileManager.defaultManager createDirectoryAtURL:dir withIntermediateDirectories:NO attributes:nil error:nil]) {
        self.caption.text=@"No se pudo preparar el archivo"; return;
    }
    self.exportFolder=dir;
    if (![bytes writeToURL:file options:NSDataWritingAtomic|NSDataWritingFileProtectionComplete error:nil]) {
        [self clearExport]; self.caption.text=@"No se pudo guardar el archivo"; return;
    }
    UIDocumentPickerViewController *picker=[[UIDocumentPickerViewController alloc] initForExportingURLs:@[file] asCopy:YES];
    self.exportPicker=picker; picker.delegate=self;
    [self presentViewController:picker animated:YES completion:nil];
}
- (void)documentPickerWasCancelled:(UIDocumentPickerViewController *)controller {
    if (controller==self.exportPicker) [self clearExport];
}
- (void)documentPicker:(UIDocumentPickerViewController *)controller didPickDocumentsAtURLs:(NSArray<NSURL *> *)urls {
    if (controller==self.exportPicker) {
        [self clearExport]; self.caption.text=@"Mapa guardado en Archivos"; return;
    }
    NSURL *url=urls.firstObject;
    if (urls.count!=1 || !url.isFileURL ||
        ![@[@"sonexo",@"json"] containsObject:url.pathExtension.lowercaseString]) {
        self.caption.text=@"Elige un mapa .sonexo o .json"; return;
    }
    NSUInteger ticket=++self.request;
    self.caption.text=@"Leyendo mapa…";
    __weak SXOrbitController *weak=self;
    dispatch_async(dispatch_get_global_queue(QOS_CLASS_USER_INITIATED,0), ^{
        NSNumber *regular=nil, *size=nil, *link=nil;
        [url getResourceValue:&regular forKey:NSURLIsRegularFileKey error:nil];
        [url getResourceValue:&link forKey:NSURLIsSymbolicLinkKey error:nil];
        [url getResourceValue:&size forKey:NSURLFileSizeKey error:nil];
        NSDictionary *doc=nil;
        if (regular.boolValue && !link.boolValue && size.unsignedIntegerValue>0 && size.unsignedIntegerValue<=OFileLimit) {
            NSFileHandle *handle=[NSFileHandle fileHandleForReadingFromURL:url error:nil];
            NSData *bytes=[handle readDataUpToLength:OFileLimit+1 error:nil];
            [handle closeAndReturnError:nil];
            if (bytes.length==size.unsignedIntegerValue) doc=OFileDecode(bytes);
        }
        dispatch_async(dispatch_get_main_queue(), ^{
            SXOrbitController *screen=weak;
            if (!screen || screen.request!=ticket || !screen.view.window) return;
            if (!doc) {
                screen.caption.text=@"Mapa no válido o mayor de 4 MiB"; return;
            }
            NSDictionary *map=OFileResolve(doc,SXTracks());
            if (!map) {
                // The user's selection authorizes importing only the validated
                // metadata. Convert to existing IDs again after Rust merges it.
                NSInteger count=SXImportTracks(doc[@"tracks"]);
                if (count>=0) map=OFileResolve(doc,SXTracks());
            }
            if (!map) { screen.caption.text=@"No se pudieron identificar todas las pistas"; return; }
            [screen loadMap:map]; screen.caption.text=@"Mapa abierto. Usa el menú para guardarlo.";
        });
    });
}
- (void)presentShare:(NSString *)link {
    if (!self.view.window || self.presentedViewController) return;
    UIActivityViewController *sheet=[[UIActivityViewController alloc] initWithActivityItems:@[[NSURL URLWithString:link]] applicationActivities:nil];
    sheet.popoverPresentationController.barButtonItem=self.navigationItem.rightBarButtonItem;
    [self presentViewController:sheet animated:YES completion:nil];
}
- (void)share:(BOOL)shorten {
    NSString *link=OLink(self.items,self.personal);
    if (!link || (shorten && link.length>5000)) {
        [self message:@"El enlace supera el límite" body:shorten?@"Prueba compartir el enlace completo o abre una sola canción.":@"Exporta el archivo .sonexo o abre la pestaña Canción para compartir hasta ocho conexiones."];
        return;
    }
    if (!shorten) { [self presentShare:link]; return; }
    UIAlertController *alert=[UIAlertController alertControllerWithTitle:@"Acortar con is.gd" message:@"El servicio recibirá el enlace público con los títulos, artistas y álbumes del mapa. Cualquier persona con el enlace podrá abrirlo." preferredStyle:UIAlertControllerStyleAlert];
    [alert addAction:[UIAlertAction actionWithTitle:@"Cancelar" style:UIAlertActionStyleCancel handler:nil]];
    [alert addAction:[UIAlertAction actionWithTitle:@"Continuar" style:UIAlertActionStyleDefault handler:^(UIAlertAction *action){
        NSURLComponents *u=[NSURLComponents componentsWithString:@"https://is.gd/create.php"];
        u.queryItems=@[[NSURLQueryItem queryItemWithName:@"format" value:@"json"],[NSURLQueryItem queryItemWithName:@"url" value:link]];
        self.caption.text=@"Creando enlace corto…";
        NSUInteger ticket=++self.request;
        OGet(u.URL,4096,^(NSData *data){
            if (self.request!=ticket) return;
            id result=OJSON(data);
            NSString *tiny=[result isKindOfClass:NSDictionary.class] ? result[@"shorturl"] : nil;
            BOOL ok=OMatch(tiny,@"^https://is[.]gd/[A-Za-z0-9_]{1,30}$");
            self.caption.text=ok ? @"Enlace corto listo" : @"is.gd no disponible. Enlace completo listo.";
            [self presentShare:ok?tiny:link];
        });
    }]];
    [self presentViewController:alert animated:YES completion:nil];
}
- (void)paste {
    UIAlertController *alert=[UIAlertController alertControllerWithTitle:@"Abrir mapa" message:@"Pega un enlace de Sonexo o de is.gd. Se consultará el servicio correspondiente para resolver enlaces cortos. Las pistas externas se añadirán al catálogo sin marcarlas como favoritas." preferredStyle:UIAlertControllerStyleAlert];
    [alert addTextFieldWithConfigurationHandler:^(UITextField *input){
        input.keyboardType=UIKeyboardTypeURL; input.autocapitalizationType=UITextAutocapitalizationTypeNone;
        input.autocorrectionType=UITextAutocorrectionTypeNo; input.placeholder=@"https://www.sonexo.app/…";
    }];
    [alert addAction:[UIAlertAction actionWithTitle:@"Cancelar" style:UIAlertActionStyleCancel handler:nil]];
    __weak UIAlertController *weak=alert;
    [alert addAction:[UIAlertAction actionWithTitle:@"Abrir" style:UIAlertActionStyleDefault handler:^(UIAlertAction *action){
        NSString *link=[weak.textFields.firstObject.text stringByTrimmingCharactersInSet:NSCharacterSet.whitespaceAndNewlineCharacterSet];
        NSUInteger ticket=++self.request; self.caption.text=@"Abriendo mapa…";
        if ([SXCall(@"options",nil)[@"offline"] boolValue] && ![link containsString:@"#g="]) {
            self.caption.text=@"El enlace corto necesita conexión"; return;
        }
        ODecode(link,YES,^(id payload){
            if (ticket!=self.request || !self.view.window) return;
            NSArray *catalog=SXTracks();
            NSMutableArray *extra=[NSMutableArray array];
            NSMutableArray *tuples=[NSMutableArray array];
            if ([payload isKindOfClass:NSArray.class] && [payload count]==2 && [payload[1] isKindOfClass:NSArray.class] && [payload[1] count]<=8) {
                [tuples addObject:payload[0]];
                for (id row in payload[1]) if ([row isKindOfClass:NSArray.class] && [row count]==6) [tuples addObject:row[0]];
            } else if ([payload isKindOfClass:NSDictionary.class] && [payload[@"orbit"] isKindOfClass:NSArray.class] && [payload[@"orbit"] count]<=500) {
                [tuples addObjectsFromArray:payload[@"orbit"]];
            }
            for (NSArray *tuple in tuples) {
                if (![tuple isKindOfClass:NSArray.class] || tuple.count!=8 || OResolve(tuple,catalog) ||
                    !OString(tuple[0],120) || !OString(tuple[1],200) || ![tuple[1] length] ||
                    !OString(tuple[2],160) || ![tuple[2] length] || !OString(tuple[3],180)) continue;
                NSString *albumID=OMatch(tuple[0],@"^[0-9]{1,15}$") ? tuple[0] : @"";
                if (!OString(tuple[5],320) || !OInteger(tuple[6],9007199254740991ULL) ||
                    ![tuple[7] isKindOfClass:NSArray.class] || [tuple[7] count]>4) continue;
                NSString *image=[@"https://" stringByAppendingString:tuple[5]];
                NSMutableDictionary *song=[OFileTrack(@{@"title":tuple[1],@"artist":tuple[2],@"album":tuple[3],
                    @"album_id":albumID,@"year":tuple[4],@"cover":image,@"apple":tuple[6],@"genres":tuple[7]},NO) mutableCopy];
                if (!song) continue;
                song[@"id"]=[NSString stringWithFormat:@"candidate-%lu",(unsigned long)extra.count];
                [extra addObject:song];
            }
            if (extra.count && OReadPayload(payload,[catalog arrayByAddingObjectsFromArray:extra])) {
                NSMutableArray *entries=[NSMutableArray array];
                for (NSDictionary *song in extra) {
                    NSMutableDictionary *entry=song.mutableCopy;
                    [entry removeObjectForKey:@"id"];
                    [entries addObject:entry];
                }
                SXImportTracks(entries);
                catalog=SXTracks();
            }
            NSDictionary *map=OReadPayload(payload,catalog);
            if (!map) { self.caption.text=@"Enlace no válido o canción no disponible"; return; }
            [self loadMap:map]; self.caption.text=@"Mapa abierto. Usa el menú para guardarlo.";
        });
    }]];
    [self presentViewController:alert animated:YES completion:nil];
}
@end

void SXShowOrbit(UIViewController *host) {
    if (!host || host.presentedViewController) return;
    UINavigationController *nav=[[UINavigationController alloc] initWithRootViewController:[SXOrbitController new]];
    nav.overrideUserInterfaceStyle=UIUserInterfaceStyleDark;
    nav.modalPresentationStyle=UIModalPresentationFullScreen;
    [host presentViewController:nav animated:YES completion:nil];
}

BOOL SXOrbitSelfTest(void) {
    NSArray *tracks=@[@{@"id":@"a",@"artist":@"Ñandú",@"title":@"Río",@"album_id":@123},
                      @{@"id":@"b",@"artist":@"Luz",@"title":@"Sol",@"album_id":@456,@"score":@87.5}];
    for (NSNumber *mode in @[@NO,@YES]) {
        __block NSDictionary *map=nil;
        ODecode(OLink(tracks,mode.boolValue),NO,^(id payload){ map=OReadPayload(payload,tracks); });
        if (!OValid(map) || ![map[@"tracks"] isEqual:@[@"a",@"b"]] || ![map[@"orbit"] isEqual:mode]) return NO;
        if (!mode.boolValue && [map[@"scores"][1] doubleValue]!=87.5) return NO;
    }
    // The .sonexo/JSON path is independent of public links and signing.
    NSArray *weights=@[@95,@90,@60,@20,@8,@30,@75,@18];
    NSData *file=OFileEncode(@"Verano",NO,tracks,weights);
    NSDictionary *snapshot=OFileDecode(file);
    NSDictionary *imported=OFileResolve(snapshot,tracks);
    if (![imported[@"tracks"] isEqual:@[@"a",@"b"]] || ![imported[@"weights"] isEqual:weights] ||
        ![imported[@"name"] isEqual:@"Verano"] || ![imported[@"scores"] isEqual:@[@100,@87.5]] ||
        ![snapshot[@"tracks"][0][@"album_id"] isEqual:@"123"]) return NO;
    NSMutableDictionary *bad=[snapshot mutableCopy];
    bad[@"scores"]=@[@100,@101];
    if (OFileMap(bad,NO)) return NO;
    bad[@"scores"]=@[@100,@0]; bad[@"weights"]=@[@100];
    if (OFileMap(bad,NO)) return NO;
    bad[@"weights"]=weights; bad[@"tracks"]=@[@{},NSNull.null];
    if (OFileMap(bad,NO)) return NO;
    NSDictionary *local=@{@"id":@"file:Music/private.mp3",@"artist":@"Cielo",@"title":@"Luna",
        @"preview":@"file:///Music/private.mp3",@"cover":@"https://other.invalid/c.png",@"local":@YES,@"plays":@41};
    NSData *safe=OFileEncode(@"Casa",YES,@[local],weights);
    NSDictionary *clean=OFileDecode(safe);
    if (!clean || clean[@"tracks"][0][@"id"] || clean[@"tracks"][0][@"preview"] ||
        clean[@"tracks"][0][@"cover"] || clean[@"tracks"][0][@"plays"] ||
        [[[NSString alloc] initWithData:safe encoding:NSUTF8StringEncoding] containsString:@"private.mp3"]) return NO;
    // Compact catalog tuples from Desktop use a score scaled by 240.
    NSArray *selection=@[@[@"123",@"Río"],@[@[@[@"456",@"Sol"],@19200,@NO,@NO,@[@"tempo"],@YES]]];
    NSDictionary *compact=OReadPayload(selection,tracks);
    if ([compact[@"scores"][1] doubleValue]!=80) return NO;
    if (OReadPayload(@[@[@"123",@"Río"],@[@[@[@"456",@"Sol"],@24001,@NO,@NO,@[],@NO]]],tracks)) return NO;
    __block BOOL rejected=NO;
    ODecode(@"https://sonexo.app.invalid/#g=AAAA",NO,^(id payload){ rejected=(payload==nil); });
    return rejected;
}
