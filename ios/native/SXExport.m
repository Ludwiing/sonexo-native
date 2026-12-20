// A frozen, visual-only orbit. No capture of the device screen, player, or audio.
// UIKit's main queue supplies the snapshot. The video worker sees only the drawing
// assets, never the Rust playback state or any local music file.
#import "SXBridge.h"
#import <AVFoundation/AVFoundation.h>
#import <CoreVideo/CoreVideo.h>
#import <QuartzCore/QuartzCore.h>
#import <math.h>


enum { SXPWidth = 1080, SXPHeight = 1920, SXPFPS = 24, SXPFrames = 6 * SXPFPS };
static const CGFloat SXPSpan = 2.0 * M_PI;
static UIColor *SXPColor(unsigned rgb, CGFloat alpha) {
    return [UIColor colorWithRed:((rgb >> 16) & 255) / 255.0 green:((rgb >> 8) & 255) / 255.0
                            blue:(rgb & 255) / 255.0 alpha:alpha];
}
static NSString *SXPString(id value) {
    if (![value isKindOfClass:NSString.class]) return @"";
    NSString *s = value;
    if (s.length > 300) s = [s substringWithRange:[s rangeOfComposedCharacterSequencesForRange:NSMakeRange(0, 300)]];
    return [[s componentsSeparatedByCharactersInSet:NSCharacterSet.controlCharacterSet] componentsJoinedByString:@" "];
}
static NSString *SXPCover(id raw) {
    if (![raw isKindOfClass:NSString.class] || ![raw length] || [raw length] > 2048) return nil;
    NSURLComponents *u = [NSURLComponents componentsWithString:raw];
    if (![u.scheme.lowercaseString isEqual:@"https"] || ![u.host.lowercaseString hasSuffix:@".mzstatic.com"]
        || u.port || u.user || u.password || u.query || u.fragment || ![u.path hasPrefix:@"/image/thumb/"]
        || [u.path.pathComponents containsObject:@".."]) return nil;
    return u.URL.absoluteString;
}
static void SXPText(NSString *text, CGFloat x, CGFloat y, CGFloat width, CGFloat size, UIFontWeight weight,
                    NSTextAlignment align, UIColor *color) {
    if (!text.length) return;
    NSMutableParagraphStyle *style = [NSMutableParagraphStyle new];
    style.alignment = align;
    style.lineBreakMode = NSLineBreakByTruncatingTail;
    UIFont *font = [UIFont systemFontOfSize:size weight:weight];
    CGFloat measure = [text sizeWithAttributes:@{NSFontAttributeName:font}].width;
    if (measure > width) font = [UIFont systemFontOfSize:size * MAX(.76, width/measure) weight:weight];
    [text drawInRect:CGRectMake(x,y-font.lineHeight/2,width,ceil(font.lineHeight)+2)
      withAttributes:@{NSFontAttributeName:font,NSForegroundColorAttributeName:color,NSParagraphStyleAttributeName:style}];
}
static CGRect SXPBox(CGPoint c, CGFloat d) { return CGRectMake(c.x-d/2,c.y-d/2,d,d); }
static void SXPHalo(CGContextRef ctx, CGPoint center, CGFloat radius, UIColor *color) {
    CGColorSpaceRef space = CGColorSpaceCreateDeviceRGB();
    NSArray *stops = @[(__bridge id)color.CGColor, (__bridge id)[color colorWithAlphaComponent:0].CGColor];
    CGGradientRef g = CGGradientCreateWithColors(space, (__bridge CFArrayRef)stops, NULL);
    CGContextDrawRadialGradient(ctx,g,center,0,center,radius,0);
    CGGradientRelease(g);
    CGColorSpaceRelease(space);
}
static UIGraphicsImageRenderer *SXPRenderer(CGSize size, BOOL opaque) {
    UIGraphicsImageRendererFormat *f = [UIGraphicsImageRendererFormat defaultFormat];
    f.scale = 1;
    f.opaque = opaque;
    f.preferredRange = UIGraphicsImageRendererFormatRangeStandard;
    return [[UIGraphicsImageRenderer alloc] initWithSize:size format:f];
}
// Each cover is rasterized exactly once. The atlas also provides a local,
// deterministic fallback when there is no suitable artwork or no connection.
static UIImage *SXPTile(NSDictionary *song, UIImage *image, NSUInteger index) {
    return [SXPRenderer(CGSizeMake(360,360),NO) imageWithActions:^(UIGraphicsImageRendererContext *r) {
        UIColor *edge = index == 1 ? SXPColor(0xffdb9f,1) : SXPColor(0x98edff,1);
        CGRect box = CGRectMake(12,12,336,336);
        UIBezierPath *clip = [UIBezierPath bezierPathWithRoundedRect:box cornerRadius:83];
        CGContextSaveGState(r.CGContext);
        [clip addClip];
        [SXPColor(0x161535,1) setFill]; UIRectFill(box);
        if (image.size.width > 0 && image.size.height > 0) {
            CGFloat s = 336 / MIN(image.size.width,image.size.height);
            [image drawInRect:CGRectMake(180-image.size.width*s/2,180-image.size.height*s/2,image.size.width*s,image.size.height*s)];
        } else {
            NSString *name = song[@"title"];
            UIColor *glow = [UIColor colorWithHue:fmod(.46 + index*.129,1) saturation:.83 brightness:.91 alpha:.85];
            SXPHalo(r.CGContext, CGPointMake(61,57), 395, glow);
            SXPHalo(r.CGContext, CGPointMake(312,310), 330, SXPColor(0x7e37ff,.87));
            NSString *initial = name.length ? [name substringWithRange:[name rangeOfComposedCharacterSequenceAtIndex:0]].uppercaseString : @"♫";
            SXPText(initial,40,180,280,158,UIFontWeightBold,NSTextAlignmentCenter,UIColor.whiteColor);
        }
        CGContextRestoreGState(r.CGContext);
        [edge setStroke]; clip.lineWidth = index ? 6 : 4; [clip stroke];
        if (index) {
            [edge setFill]; CGContextFillEllipseInRect(r.CGContext, CGRectMake(0,252,108,108));
            SXPText(@(index).stringValue,0,306,108,66,UIFontWeightBold,NSTextAlignmentCenter,SXPColor(0x111127,1));
        }
    }];
}

@interface SXPComposition : NSObject
@property(nonatomic,copy) NSArray<UIImage *> *tiles;
@property(nonatomic,strong) UIImage *back;
@property(nonatomic) CGPoint origin;
@end
@implementation SXPComposition
@end

static SXPComposition *SXPCompose(NSArray<NSDictionary *> *songs, NSDictionary<NSString *,UIImage *> *art, BOOL wide) {
    SXPComposition *stage = [SXPComposition new];
    NSMutableArray *tiles = [NSMutableArray array];
    for (NSDictionary *song in songs) [tiles addObject:SXPTile(song,art[song[@"cover"]],tiles.count)];
    stage.tiles = tiles;
    CGPoint origin = wide ? CGPointMake(556,540) : CGPointMake(540,795);
    stage.origin = origin;
    CGSize size = wide ? CGSizeMake(1920,1080) : CGSizeMake(1080,1920);
    stage.back = [SXPRenderer(size,YES) imageWithActions:^(UIGraphicsImageRendererContext *r) {
        CGContextRef c = r.CGContext;
        [SXPColor(0x08091b,1) setFill]; UIRectFill((CGRect){CGPointZero,size});
        SXPHalo(c,CGPointMake(origin.x+305,origin.y-265),700,SXPColor(0x086699,.53));
        SXPHalo(c,CGPointMake(origin.x-255,origin.y+220),665,SXPColor(0x5934b8,.56));
        SXPHalo(c,origin,330,SXPColor(0x61ddff,.54));
        uint32_t seed = 8221;
        for (NSUInteger i=0;i<1380;++i) {
            seed=seed*1664525u+1013904223u; CGFloat x = (seed>>8) / 16777216.0 * size.width;
            seed=seed*1664525u+1013904223u; CGFloat y = (seed>>8) / 16777216.0 * size.height;
            CGFloat d = i%89 ? 1.4+(i%7)*.24 : 4;
            CGContextSetRGBFillColor(c,.79,.9,1,.12+.07*(i%6));
            CGContextFillEllipseInRect(c,CGRectMake(x,y,d,d));
        }
        CGContextSaveGState(c);
        CGContextTranslateCTM(c,origin.x,origin.y);
        CGContextRotateCTM(c,-.23);
        for (NSUInteger i=0;i<3;++i) {
            CGFloat radius = i==0 ? 268 : i==1 ? 388 : 470;
            CGContextSetRGBStrokeColor(c,.63,.87,1,i==1 ? .32 : .16);
            CGContextSetLineWidth(c,1.8);
            CGContextStrokeEllipseInRect(c, CGRectMake(-radius,-.88*radius,2*radius,1.76*radius));
        }
        CGContextRestoreGState(c);
        NSDictionary *focus = songs.firstObject;
        UIColor *teal = SXPColor(0x98edff,1), *muted = SXPColor(0xc3c8e8,1), *white = UIColor.whiteColor;
        CGFloat x=wide ? 1102 : 58, width=wide ? 738 : 964, y=wide ? 108 : 115;
        NSTextAlignment align = wide ? NSTextAlignmentLeft : NSTextAlignmentCenter;
        SXPText(@"iSonexo     /     ÓRBITA MUSICAL",x,y,width,30,UIFontWeightSemibold,align,teal);
        SXPText(focus[@"title"],x,y+97,width,wide?65:79,UIFontWeightBold,align,white);
        SXPText(focus[@"artist"],x,y+173,width,43,UIFontWeightMedium,align,muted);
        NSUInteger n = songs.count-1;
        CGFloat anchor = wide ? 357 : 1322;
        SXPText(n?@"CONEXIONES":@"ÁLBUM",x,anchor,width,26,UIFontWeightSemibold,NSTextAlignmentLeft,teal);
        if (n) SXPText(@"AFINIDAD",x,anchor,width,26,UIFontWeightSemibold,NSTextAlignmentRight,teal);
        else SXPText([focus[@"album"] length] ? focus[@"album"] : @"Mi música",x,anchor+88,width,40,UIFontWeightMedium,align,white);
        for (NSUInteger i=0;i<n;++i) {
            NSDictionary *song=songs[i+1];
            BOOL columns = !wide && n>4;
            CGFloat w = columns ? (width-52)/2 : width;
            CGFloat left = x + (columns ? (i/4)*(w+52) : 0);
            CGFloat yy = anchor + (wide ? 56 + i*79 : 80 + (i%4)*109);
            UIColor *accent = i==0 ? SXPColor(0xffdb9f,1) : teal;
            [[white colorWithAlphaComponent:.12] setFill]; UIRectFill(CGRectMake(left,yy-(wide?39:52),w,1));
            SXPText(@(i+1).stringValue,left,yy,34,30,UIFontWeightBold,NSTextAlignmentLeft,accent);
            SXPText(song[@"title"],left+45,yy-15,w-145,32,UIFontWeightSemibold,NSTextAlignmentLeft,white);
            SXPText(song[@"artist"],left+45,yy+18,w-145,26,UIFontWeightRegular,NSTextAlignmentLeft,muted);
            if (song[@"score"]) SXPText([NSString stringWithFormat:@"%.0f%%",[song[@"score"] doubleValue]],
                                        left+w-95,yy,95,31,UIFontWeightSemibold,NSTextAlignmentRight,accent);
        }
        if (!wide) SXPText(@"S O N E X O  .  A P P",0,1830,1080,25,UIFontWeightMedium,NSTextAlignmentCenter,muted);
    }];
    return stage;
}
// Render in UIKit's top-left coordinate space, including in the video pixel buffer.
static void SXPDraw(SXPComposition *stage, double phase) {
    CGContextRef c = UIGraphicsGetCurrentContext();
    [stage.back drawAtPoint:CGPointZero];
    CGPoint a = stage.origin;
    NSUInteger count = stage.tiles.count - 1;
    for (NSUInteger i=0;i<count;++i) {
        double angle = SXPSpan * ((i+.5)/count + phase);
        CGFloat x=388*cos(angle), y=388*.88*sin(angle);
        CGFloat dx=x*cos(.23)+y*sin(.23), dy=y*cos(.23)-x*sin(.23);
        CGPoint b=CGPointMake(a.x+dx,a.y+dy);
        CGPoint k=CGPointMake(a.x+dx*.5+dy*.21,a.y+dy*.5-dx*.21);
        UIColor *color = i==0 ? SXPColor(0xffda94,1) : SXPColor(0x8aeaff,1);
        [[color colorWithAlphaComponent:.6] setStroke]; CGContextSetLineWidth(c,i==0?3:2);
        CGContextMoveToPoint(c,a.x,a.y); CGContextAddQuadCurveToPoint(c,k.x,k.y,b.x,b.y); CGContextStrokePath(c);
        double t=fmod(phase*3+i*.28,1), u=1-t;
        CGPoint p=CGPointMake(u*u*a.x+2*u*t*k.x+t*t*b.x,u*u*a.y+2*u*t*k.y+t*t*b.y);
        [[color colorWithAlphaComponent:.32] setFill]; CGContextFillEllipseInRect(c,SXPBox(p,22));
        [color setFill]; CGContextFillEllipseInRect(c,SXPBox(p,9));
        CGFloat side = 155 + 14*sin(angle);
        [stage.tiles[i+1] drawInRect:SXPBox(b,side)];
    }
    // The pulse gives single-track maps a subtle movement too.
    CGFloat d = (count ? 266 : 347) + 4*sin(phase*SXPSpan*2);
    for (int i=0;i<3;i++) {
        CGFloat f=fmod(phase*2+i/3.,1);
        CGContextSetRGBStrokeColor(c,.52,.89,1,.42*(1-f)); CGContextSetLineWidth(c,2.5);
        CGContextStrokeEllipseInRect(c,SXPBox(a,d+62+142*f));
    }
    [stage.tiles.firstObject drawInRect:SXPBox(a,d)];
}
static UIImage *SXPStill(SXPComposition *stage) {
    return [SXPRenderer(stage.back.size,YES) imageWithActions:^(UIGraphicsImageRendererContext *r) { SXPDraw(stage,0); }];
}

// The bounded readiness wait runs on a worker, so a stopped encoder cannot
// deadlock dismissal. A new buffer is borrowed for each presentation timestamp.
static BOOL SXPAppend(AVAssetWriterInputPixelBufferAdaptor *pool, SXPComposition *scene, int index) {
    CVPixelBufferRef pixels = NULL;
    CVPixelBufferPoolRef source = pool.pixelBufferPool;
    if (!source || CVPixelBufferPoolCreatePixelBuffer(NULL,source,&pixels) != kCVReturnSuccess) return NO;
    BOOL ok = NO;
    if (CVPixelBufferLockBaseAddress(pixels,0)==kCVReturnSuccess) {
        CGColorSpaceRef colors = CGColorSpaceCreateWithName(kCGColorSpaceSRGB);
        CGContextRef c = CGBitmapContextCreate(CVPixelBufferGetBaseAddress(pixels),SXPWidth,SXPHeight,8,
                              CVPixelBufferGetBytesPerRow(pixels),colors,kCGBitmapByteOrder32Little|kCGImageAlphaPremultipliedFirst);
        CGColorSpaceRelease(colors);
        if (c) {
            CGContextTranslateCTM(c,0,SXPHeight);
            CGContextScaleCTM(c,1,-1);
            UIGraphicsPushContext(c);
            SXPDraw(scene,(double)index/SXPFrames);
            UIGraphicsPopContext();
            CGContextRelease(c);
            ok=YES;
        }
        CVPixelBufferUnlockBaseAddress(pixels,0);
        if (ok) ok = [pool appendPixelBuffer:pixels withPresentationTime:CMTimeMake(index,SXPFPS)];
    }
    CVPixelBufferRelease(pixels);
    return ok;
}

@interface SXPRenderJob : NSObject
@property(atomic) BOOL cancelled;
@end
@implementation SXPRenderJob
- (void)writeVideo:(SXPComposition *)scene to:(NSURL *)url progress:(void (^)(float))progress done:(void (^)(BOOL))done {
    AVAssetWriter *writer = [[AVAssetWriter alloc] initWithURL:url fileType:AVFileTypeMPEG4 error:NULL];
    NSDictionary *settings = @{AVVideoCodecKey:AVVideoCodecTypeH264, AVVideoWidthKey:@(SXPWidth),
        AVVideoHeightKey:@(SXPHeight), AVVideoCompressionPropertiesKey:@{AVVideoAverageBitRateKey:@7400000,
        AVVideoExpectedSourceFrameRateKey:@(SXPFPS), AVVideoMaxKeyFrameIntervalKey:@(SXPFPS)}};
    if (!writer || ![writer canApplyOutputSettings:settings forMediaType:AVMediaTypeVideo]) { done(NO); return; }
    AVAssetWriterInput *input = [AVAssetWriterInput assetWriterInputWithMediaType:AVMediaTypeVideo outputSettings:settings];
    input.expectsMediaDataInRealTime = NO;
    NSDictionary *format = @{(__bridge NSString *)kCVPixelBufferPixelFormatTypeKey:@(kCVPixelFormatType_32BGRA),
        (__bridge NSString *)kCVPixelBufferWidthKey:@(SXPWidth), (__bridge NSString *)kCVPixelBufferHeightKey:@(SXPHeight),
        (__bridge NSString *)kCVPixelBufferCGBitmapContextCompatibilityKey:@YES};
    AVAssetWriterInputPixelBufferAdaptor *pool = [AVAssetWriterInputPixelBufferAdaptor
        assetWriterInputPixelBufferAdaptorWithAssetWriterInput:input sourcePixelBufferAttributes:format];
    if (![writer canAddInput:input]) { done(NO); return; }
    [writer addInput:input];
    if (![writer startWriting]) { done(NO); return; }
    [writer startSessionAtSourceTime:kCMTimeZero];
    for (int i=0; i<SXPFrames; ++i) @autoreleasepool {
        CFTimeInterval deadline = CACurrentMediaTime()+10;
        while (!input.readyForMoreMediaData && writer.status==AVAssetWriterStatusWriting &&
               !self.cancelled && CACurrentMediaTime()<deadline) [NSThread sleepForTimeInterval:.008];
        if (self.cancelled || writer.status!=AVAssetWriterStatusWriting || !input.readyForMoreMediaData || !SXPAppend(pool,scene,i)) {
            if (writer.status==AVAssetWriterStatusWriting) [writer cancelWriting];
            done(NO);
            return;
        }
        if (i%6==0) progress((i+1.f)/SXPFrames);
    }
    [writer endSessionAtSourceTime:CMTimeMake(SXPFrames,SXPFPS)];
    [input markAsFinished];
    [writer finishWritingWithCompletionHandler:^{ done(writer.status==AVAssetWriterStatusCompleted && !self.cancelled); }];
}
@end

// Both a real second display and an explicitly mirrored full-screen preview
// use the same static typography and continuously animated orbital plane.
@interface SXPMonitorView : UIView
@property(nonatomic,strong) SXPComposition *wide;
@property(nonatomic,strong) SXPComposition *tall;
@property(nonatomic,strong) CADisplayLink *clock;
@property(nonatomic) CFTimeInterval start;
@end
@implementation SXPMonitorView
- (void)tick:(CADisplayLink *)clock { [self setNeedsDisplay]; }
- (void)stop {
    [self.clock invalidate];
    self.clock=nil;
}
- (void)didMoveToWindow {
    [super didMoveToWindow];
    [self stop];
    if (!self.window) return;
    self.start=CACurrentMediaTime();
    self.contentMode=UIViewContentModeRedraw;
    if (!UIAccessibilityIsReduceMotionEnabled()) {
        self.clock = [CADisplayLink displayLinkWithTarget:self selector:@selector(tick:)];
        self.clock.preferredFramesPerSecond=24;
        [self.clock addToRunLoop:NSRunLoop.mainRunLoop forMode:NSRunLoopCommonModes];
    }
    [self setNeedsDisplay];
}
- (void)drawRect:(CGRect)rect {
    [SXPColor(0x08091b,1) setFill]; UIRectFill(self.bounds);
    CGRect area=UIEdgeInsetsInsetRect(self.bounds,self.safeAreaInsets);
    SXPComposition *scene = area.size.width>=area.size.height ? self.wide : self.tall;
    if (!scene || CGRectIsEmpty(area)) return;
    CGSize size=scene.back.size;
    CGFloat scale = MIN(area.size.width/size.width,area.size.height/size.height);
    CGContextRef c=UIGraphicsGetCurrentContext();
    CGContextSaveGState(c);
    CGContextTranslateCTM(c,CGRectGetMidX(area)-size.width*scale/2,CGRectGetMidY(area)-size.height*scale/2);
    CGContextScaleCTM(c,scale,scale);
    SXPDraw(scene,self.clock ? fmod((CACurrentMediaTime()-self.start)/38.,1) : 0);
    CGContextRestoreGState(c);
}
@end

@interface SXPExportController : UIViewController
@property(nonatomic,copy) NSArray<NSDictionary *> *songs;
@property(nonatomic,strong) NSMutableDictionary<NSString *,UIImage *> *art;
@property(nonatomic,strong) SXPComposition *scene;
@property(nonatomic,strong) UIImageView *poster;
@property(nonatomic,strong) UILabel *status;
@property(nonatomic,strong) UIProgressView *progress;
@property(nonatomic,strong) UIButton *png, *video, *display;
@property(nonatomic,strong) SXPRenderJob *job;
@property(nonatomic,strong) UIWindow *external;
@property(nonatomic,strong) SXPMonitorView *monitor;
@property(nonatomic) BOOL closed;
@end
@implementation SXPExportController
- (void)stopMonitor {
    [self.monitor stop];
    [self.monitor removeFromSuperview]; self.monitor=nil;
    self.external.hidden=YES;
    self.external.rootViewController=nil; self.external=nil;
    [self.display setTitle:@"Pantalla externa o AirPlay" forState:UIControlStateNormal];
}
- (void)dealloc {
    _job.cancelled=YES;
    [_monitor stop];
    _external.hidden=YES;
    [NSNotificationCenter.defaultCenter removeObserver:self];
}
- (void)close {
    self.closed=YES; self.job.cancelled=YES;
    [self stopMonitor];
    [self dismissViewControllerAnimated:YES completion:nil];
}
- (void)lostScreen:(NSNotification *)n {
    if (self.external && self.external.screen==n.object) {
        [self stopMonitor];
        self.status.text=@"Se desconectó la pantalla.";
    }
}
- (void)background:(NSNotification *)n {
    self.job.cancelled=YES;
    if (self.external) [self stopMonitor];
}
- (void)endPreview:(UITapGestureRecognizer *)tap {
    [self stopMonitor];
    [self dismissViewControllerAnimated:YES completion:nil];
}
- (void)showMonitor:(UIButton *)sender {
    if (self.external) { [self stopMonitor]; self.status.text=@"Presentación terminada."; return; }
    UIViewController *screen=[UIViewController new];
    screen.modalPresentationStyle=UIModalPresentationFullScreen;
    screen.overrideUserInterfaceStyle=UIUserInterfaceStyleDark;
    screen.view.backgroundColor=UIColor.blackColor;
    self.monitor=[[SXPMonitorView alloc] initWithFrame:screen.view.bounds];
    self.monitor.autoresizingMask=UIViewAutoresizingFlexibleWidth|UIViewAutoresizingFlexibleHeight;
    self.monitor.tall=self.scene;
    self.monitor.wide=SXPCompose(self.songs,self.art,YES);
    [screen.view addSubview:self.monitor];
    UIScreen *current=self.view.window.screen;
    // This app uses a UIApplicationDelegate window on iOS 16-26. When there
    // is an external scene, honor it. Never replace another app window.
    for (UIScene *scene in UIApplication.sharedApplication.connectedScenes) {
        if (![scene isKindOfClass:UIWindowScene.class]) continue;
        UIWindowScene *ws=(UIWindowScene *)scene;
        if (ws.screen==current || ![ws.session.role isEqual:UIWindowSceneSessionRoleExternalDisplayNonInteractive]) continue;
        self.external=[[UIWindow alloc] initWithWindowScene:ws];
        break;
    }
    if (!self.external && !self.view.window.windowScene) {
        for (UIScreen *other in UIScreen.screens) if (other!=current && other!=UIScreen.mainScreen) {
            self.external=[[UIWindow alloc] initWithFrame:other.bounds];
            self.external.screen=other;
            break;
        }
    }
    if (self.external) {
        self.external.rootViewController=screen;
        self.external.hidden=NO;
        [sender setTitle:@"Detener presentación" forState:UIControlStateNormal];
        self.status.text=@"Mostrando la órbita en la pantalla externa.";
    } else {
        [screen.view addGestureRecognizer:[[UITapGestureRecognizer alloc] initWithTarget:self action:@selector(endPreview:)]];
        screen.view.isAccessibilityElement=YES;
        screen.view.accessibilityLabel=@"Presentación de la órbita. Toca dos veces para salir.";
        screen.view.accessibilityTraits=UIAccessibilityTraitButton;
        [self presentViewController:screen animated:YES completion:nil];
    }
}
- (void)shareURL:(NSURL *)url button:(UIButton *)sender {
    UIActivityViewController *share = [[UIActivityViewController alloc] initWithActivityItems:@[url] applicationActivities:nil];
    share.popoverPresentationController.sourceView=sender;
    share.popoverPresentationController.sourceRect=sender.bounds;
    __weak typeof(self) weakSelf=self;
    share.completionWithItemsHandler=^(UIActivityType type, BOOL completed, NSArray *items, NSError *error) {
        [NSFileManager.defaultManager removeItemAtURL:url error:NULL];
        dispatch_async(dispatch_get_main_queue(), ^{
            weakSelf.status.text = error ? @"No se pudo compartir. Inténtalo de nuevo." :
                completed ? @"Archivo compartido." : @"Elige cómo compartir tu órbita.";
        });
    };
    [self presentViewController:share animated:YES completion:nil];
}
- (void)exportFile:(UIButton *)sender {
    if (self.job) { self.job.cancelled=YES; self.status.text=@"Cancelando…"; return; }
    BOOL movie=(sender==self.video);
    self.job=[SXPRenderJob new];
    self.navigationController.modalInPresentation=YES;
    self.png.enabled=NO; self.display.enabled=NO;
    self.video.enabled=movie;
    if (movie) [self.video setTitle:@"Cancelar video" forState:UIControlStateNormal];
    self.progress.hidden=!movie; self.progress.progress=0;
    self.status.text=movie ? @"Preparando el video… Mantén iSonexo abierto." : @"Preparando el póster…";
    NSURL *url = [[NSURL fileURLWithPath:NSTemporaryDirectory() isDirectory:YES]
        URLByAppendingPathComponent:[NSString stringWithFormat:@"iSonexo-%@.%@",NSUUID.UUID.UUIDString,movie?@"mp4":@"png"]];
    SXPComposition *snapshot=self.scene;
    SXPRenderJob *job=self.job;
    __weak typeof(self) weakSelf=self;
    void (^done)(BOOL) = ^(BOOL success) {
        dispatch_async(dispatch_get_main_queue(), ^{
            SXPExportController *controller=weakSelf;
            BOOL usable = success && !job.cancelled && controller.viewIfLoaded.window &&
                !controller.closed && !controller.presentedViewController;
            if (!usable) [NSFileManager.defaultManager removeItemAtURL:url error:NULL];
            if (!controller || controller.closed || controller.job!=job) return;
            controller.job=nil;
            controller.navigationController.modalInPresentation=NO;
            controller.png.enabled=YES; controller.video.enabled=YES; controller.display.enabled=YES;
            [controller.video setTitle:@"Video MP4 · 6 s sin audio" forState:UIControlStateNormal];
            controller.progress.hidden=YES;
            controller.status.text=usable ? @"Elige dónde guardar o compartir." :
                job.cancelled ? @"Exportación cancelada." : @"No se pudo exportar. Comprueba el espacio disponible e inténtalo de nuevo.";
            if (usable) [controller shareURL:url button:sender];
        });
    };
    dispatch_async(dispatch_get_global_queue(QOS_CLASS_USER_INITIATED,0), ^{
        @autoreleasepool {
            if (movie) {
                [job writeVideo:snapshot to:url progress:^(float value) {
                    dispatch_async(dispatch_get_main_queue(), ^{
                        if (weakSelf.job==job) weakSelf.progress.progress=value;
                    });
                } done:done];
            } else done([UIImagePNGRepresentation(SXPStill(snapshot)) writeToURL:url options:NSDataWritingAtomic error:NULL]);
        }
    });
}
- (UIButton *)button:(NSString *)title icon:(NSString *)icon action:(SEL)action {
    UIButtonConfiguration *config = UIButtonConfiguration.tintedButtonConfiguration;
    config.image=[UIImage systemImageNamed:icon];
    config.imagePadding=10;
    config.title=title; config.cornerStyle=UIButtonConfigurationCornerStyleLarge;
    config.baseForegroundColor=SXPColor(0xa3efff,1);
    UIButton *button=[UIButton buttonWithConfiguration:config primaryAction:nil];
    [button addTarget:self action:action forControlEvents:UIControlEventTouchUpInside];
    [button.heightAnchor constraintGreaterThanOrEqualToConstant:50].active=YES;
    return button;
}
- (void)ready {
    if (self.closed || self.scene) return;
    self.scene=SXPCompose(self.songs,self.art,NO);
    self.poster.image=SXPStill(self.scene);
    self.status.text=@"Formato vertical de 1080 × 1920 px";
    self.png.enabled=YES; self.video.enabled=YES; self.display.enabled=YES;
}
- (void)viewDidLoad {
    [super viewDidLoad];
    self.title=@"Compartir órbita";
    self.view.backgroundColor=SXPColor(0x0c0d1d,1);
    self.navigationItem.rightBarButtonItem=[[UIBarButtonItem alloc] initWithBarButtonSystemItem:UIBarButtonSystemItemDone
                                                                                    target:self action:@selector(close)];
    UIScrollView *scroll=[UIScrollView new];
    scroll.translatesAutoresizingMaskIntoConstraints=NO;
    [self.view addSubview:scroll];
    UIStackView *stack=[UIStackView new]; stack.axis=UILayoutConstraintAxisVertical; stack.spacing=12;
    stack.translatesAutoresizingMaskIntoConstraints=NO;
    [scroll addSubview:stack];
    UILayoutGuide *safe=self.view.safeAreaLayoutGuide, *content=scroll.contentLayoutGuide;
    [NSLayoutConstraint activateConstraints:@[
        [scroll.leadingAnchor constraintEqualToAnchor:safe.leadingAnchor], [scroll.trailingAnchor constraintEqualToAnchor:safe.trailingAnchor],
        [scroll.topAnchor constraintEqualToAnchor:safe.topAnchor], [scroll.bottomAnchor constraintEqualToAnchor:safe.bottomAnchor],
        [stack.leadingAnchor constraintEqualToAnchor:content.leadingAnchor constant:20],
        [stack.trailingAnchor constraintEqualToAnchor:content.trailingAnchor constant:-20],
        [stack.topAnchor constraintEqualToAnchor:content.topAnchor constant:16],
        [stack.bottomAnchor constraintEqualToAnchor:content.bottomAnchor constant:-24],
        [stack.widthAnchor constraintEqualToAnchor:scroll.frameLayoutGuide.widthAnchor constant:-40]
    ]];
    self.poster=[UIImageView new]; self.poster.contentMode=UIViewContentModeScaleAspectFit;
    self.poster.isAccessibilityElement=YES;
    self.poster.accessibilityLabel=[NSString stringWithFormat:@"Órbita de %@, %@",self.songs.firstObject[@"title"],self.songs.firstObject[@"artist"]];
    [self.poster.heightAnchor constraintEqualToConstant:318].active=YES;
    [self.poster setContentCompressionResistancePriority:UILayoutPriorityDefaultLow forAxis:UILayoutConstraintAxisHorizontal];
    self.status=[UILabel new]; self.status.numberOfLines=0; self.status.textAlignment=NSTextAlignmentCenter;
    self.status.textColor=UIColor.secondaryLabelColor;
    self.status.font=[UIFont preferredFontForTextStyle:UIFontTextStyleSubheadline];
    self.status.text=@"Preparando las portadas…";
    self.progress=[UIProgressView new]; self.progress.hidden=YES;
    self.png=[self button:@"Póster PNG" icon:@"photo" action:@selector(exportFile:)];
    self.video=[self button:@"Video MP4 · 6 s sin audio" icon:@"film" action:@selector(exportFile:)];
    self.display=[self button:@"Pantalla externa o AirPlay" icon:@"airplayvideo" action:@selector(showMonitor:)];
    self.png.enabled=NO; self.video.enabled=NO; self.display.enabled=NO;
    UILabel *note=[UILabel new]; note.numberOfLines=0; note.textAlignment=NSTextAlignmentCenter;
    note.font=[UIFont preferredFontForTextStyle:UIFontTextStyleFootnote]; note.textColor=UIColor.secondaryLabelColor;
    note.text=@"Para usar AirPlay, elige Duplicar pantalla en el Centro de control. Si no hay otra pantalla disponible, verás la presentación aquí. Toca para salir.";
    for (UIView *v in @[self.poster,self.status,self.progress,self.png,self.video,self.display,note]) [stack addArrangedSubview:v];
    [NSNotificationCenter.defaultCenter addObserver:self selector:@selector(lostScreen:) name:UIScreenDidDisconnectNotification object:nil];
    [NSNotificationCenter.defaultCenter addObserver:self selector:@selector(background:) name:UIApplicationDidEnterBackgroundNotification object:nil];
    self.art=[NSMutableDictionary dictionary];
    __weak typeof(self) weakSelf=self;
    dispatch_group_t loading=dispatch_group_create();
    for (NSDictionary *row in self.songs) {
        NSString *url=row[@"cover"];
        if (!url.length) continue;
        dispatch_group_enter(loading);
        SXOrbitArt(url,^(UIImage *image) {
            if (image && !weakSelf.scene) weakSelf.art[url]=image;
            dispatch_group_leave(loading);
        });
    }
    dispatch_group_notify(loading,dispatch_get_main_queue(),^{ [weakSelf ready]; });
    // Freeze what is on screen after a short wait. Late thumbnails cannot
    // alter the file after the user has reviewed the preview.
    dispatch_after(dispatch_time(DISPATCH_TIME_NOW, 3*NSEC_PER_SEC),dispatch_get_main_queue(),^{ [weakSelf ready]; });
}
@end

void SXShowExport(UIViewController *host) {
    if (!NSThread.isMainThread) { dispatch_async(dispatch_get_main_queue(),^{ SXShowExport(host); }); return; }
    if (!host || host.presentedViewController) return;
    NSDictionary *root=SXTrack();
    if (![root isKindOfClass:NSDictionary.class] || !SXPString(root[@"title"]).length) {
        UIAlertController *alert=[UIAlertController alertControllerWithTitle:@"Selecciona una canción"
            message:@"Abre una canción para compartir sus conexiones." preferredStyle:UIAlertControllerStyleAlert];
        [alert addAction:[UIAlertAction actionWithTitle:@"Entendido" style:UIAlertActionStyleDefault handler:nil]];
        [host presentViewController:alert animated:YES completion:nil]; return;
    }
    NSMutableArray *rows=[NSMutableArray array];
    for (NSDictionary *item in [@[root] arrayByAddingObjectsFromArray:SXNeighbors() ?: @[]]) {
        if (rows.count==9) break;
        if (![item isKindOfClass:NSDictionary.class] || !SXPString(item[@"title"]).length) continue;
        NSMutableDictionary *row=[@{@"title":SXPString(item[@"title"]),@"artist":SXPString(item[@"artist"]),
            @"album":SXPString(item[@"album"]),@"cover":SXPCover(item[@"cover"]) ?: @""} mutableCopy];
        NSNumber *score=item[@"score"];
        if (rows.count && [score isKindOfClass:NSNumber.class] && score.doubleValue>=0 && score.doubleValue<=100) row[@"score"]=score;
        [rows addObject:[row copy]];
    }
    SXPExportController *controller=[SXPExportController new];
    controller.songs=rows;
    UINavigationController *nav=[[UINavigationController alloc] initWithRootViewController:controller];
    nav.modalPresentationStyle=UIModalPresentationFormSheet;
    nav.overrideUserInterfaceStyle=UIUserInterfaceStyleDark;
    nav.preferredContentSize=CGSizeMake(520,765);
    nav.view.tintColor=SXPColor(0xa3efff,1);
    [host presentViewController:nav animated:YES completion:nil];
}

// Offline simulator probe. No live music, user library, file access or network.
BOOL SXExportSelfTest(void) {
    if (!NSThread.isMainThread || !SXPCover(@"https://is1-ssl.mzstatic.com/image/thumb/test/400.jpg") ||
        SXPCover(@"https://sub.mzstatic.com.evil.test/image/thumb/bad.jpg") ||
        SXPCover(@"https://user@a.mzstatic.com/image/thumb/a.jpg") ||
        SXPCover(@"http://is1.mzstatic.com/image/thumb/a.jpg") || SXPCover(NSNull.null)) return NO;
    @autoreleasepool {
        NSMutableArray *tracks = [NSMutableArray array];
        for (int i=0; i<=8; i++) [tracks addObject:@{@"title":[NSString stringWithFormat:@"Prueba %i",i],
                @"artist":@"Artista", @"score":@(100-i), @"cover":@"", @"album":@""}];
        SXPComposition *scene=SXPCompose(tracks,@{},NO);
        UIImage *still=SXPStill(scene);
        return scene.tiles.count==9 && CGImageGetWidth(still.CGImage)==SXPWidth &&
            CGImageGetHeight(still.CGImage)==SXPHeight && UIImagePNGRepresentation(still).length>128;
    }
}
