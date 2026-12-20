// The YouTube IFrame API supplies the clock. Never read a media URL or
// replace the official controls. The Rust owner closes the view on resign.
#import "SXBridge.h"
#import <WebKit/WebKit.h>
#import <math.h>

@interface SXEmbeddedPlayer : NSObject <WKScriptMessageHandler, WKNavigationDelegate>
@property(nonatomic, weak) WKWebView *web;
@property(nonatomic, copy) NSString *origin;
@property(nonatomic) double position, duration;
@property(nonatomic) BOOL playing, started, ready, finished, failed;
@property(nonatomic, copy) NSString *notice;
@property(nonatomic, weak) UILabel *header;
@property(nonatomic, copy) NSString *headerText;
- (void)showNotice:(NSString *)notice;
@end

static SXEmbeddedPlayer *SXMovie;

static BOOL SXCanPlay(WKWebView *web) {
    if (!web || !web.window || web.hidden || web.alpha < .01 ||
        UIApplication.sharedApplication.applicationState != UIApplicationStateActive) return NO;
    CGRect bounds = [web convertRect:web.bounds toView:web.window];
    CGRect visible = CGRectIntersection(web.window.bounds, bounds);
    return !CGRectIsNull(visible) && visible.size.width >= 200 && visible.size.height >= 200;
}

static NSString *SXYTError(NSInteger code) {
    switch (code) {
        case 2: return @"Identificador de video inválido";
        case 5: return @"Error del reproductor de YouTube";
        case 100: return @"Video privado o eliminado";
        case 101: case 150: return @"El autor exige abrir YouTube";
        case 153: return @"YouTube no reconoció la app";
        default: return @"No se pudo cargar YouTube";
    }
}

@implementation SXEmbeddedPlayer
// Messages go in the existing toolbar. Nothing covers the YouTube frame.
- (void)showNotice:(NSString *)notice {
    if (self != SXMovie) return;
    self.notice = notice;
    if (!_header || _header.superview != _web.superview) {
        for (UIView *v in _web.superview.subviews) {
            if (![v isKindOfClass:UILabel.class]) continue;
            UILabel *label = (UILabel *)v;
            if (![label.text containsString:@"YouTube"] || CGRectGetMaxY(v.frame) > CGRectGetMinY(_web.frame))
                continue;
            self.header = label;
            self.headerText = label.text;
            break;
        }
    }
    if (!self.header) return;
    _header.numberOfLines = notice.length ? 2 : 1;
    _header.adjustsFontSizeToFitWidth = YES;
    _header.minimumScaleFactor = .7;
    _header.text = notice.length ? notice : self.headerText;
}

- (void)fail:(NSInteger)code {
    if (SXMovie != self) return;
    _failed = YES;
    _playing = NO;
    _position = -1;
    [self showNotice:SXYTError(code)];
    UIAccessibilityPostNotification(UIAccessibilityAnnouncementNotification, _notice);
}

- (void)userContentController:(WKUserContentController *)controller
     didReceiveScriptMessage:(WKScriptMessage *)message {
    if (self != SXMovie || message.webView != _web || !message.frameInfo.isMainFrame ||
        ![message.name isEqual:@"sxVideo"] || ![message.body isKindOfClass:NSDictionary.class]) return;
    NSDictionary *event = message.body;
    if ([event[@"error"] isKindOfClass:NSNumber.class]) {
        [self fail:[event[@"error"] integerValue]]; return;
    }
    if (![event[@"state"] isKindOfClass:NSNumber.class]) return;
    NSInteger state = [event[@"state"] integerValue];
    if (state == 1 && !SXCanPlay(_web)) {
        [_web pauseAllMediaPlaybackWithCompletionHandler:nil];
        _playing = NO;
        return;
    }
    if (_failed && state != 1) return;
    if (!_ready || _failed || !_header.superview) [self showNotice:nil];
    _ready = YES;
    _playing = state == 1;
    if (_playing) {
        _started = YES;
        _finished = _failed = NO;
    }
    id seconds = event[@"position"], length = event[@"duration"];
    if ([seconds isKindOfClass:NSNumber.class] && [length isKindOfClass:NSNumber.class]) {
        double p = [seconds doubleValue], d = [length doubleValue];
        if (isfinite(p) && isfinite(d) && d > 0 && p >= 0 && p <= d+1 && _started) {
            _position = MIN(p,d);
            _duration = d;
        }
    }
    if (state == 0 && _started && !_finished) {
        _finished = YES;
        dispatch_async(dispatch_get_main_queue(), ^{
            if (SXMovie == self && self.finished && SXCanPlay(self.web)) SXCall(@"videoEnded", @YES);
        });
    }
}

- (void)webView:(WKWebView *)webView decidePolicyForNavigationAction:(WKNavigationAction *)action
     decisionHandler:(void (^)(WKNavigationActionPolicy))resolve {
    NSURL *url = action.request.URL;
    // The only top-level document is our local HTML. External navigation
    // initiated by the user leaves the embedded view and its message handler.
    if (action.targetFrame && (!action.targetFrame.isMainFrame ||
        [url.absoluteString isEqual:_origin] ||
        [url.absoluteString isEqual:[_origin stringByAppendingString:@"/"]] ||
        [url.absoluteString isEqual:@"about:blank"])) {
        resolve(WKNavigationActionPolicyAllow);
        return;
    }
    resolve(WKNavigationActionPolicyCancel);
    if (action.navigationType == WKNavigationTypeLinkActivated &&
        [url.scheme.lowercaseString isEqual:@"https"]) {
        [UIApplication.sharedApplication openURL:url options:@{} completionHandler:nil];
    }
}

- (void)webView:(WKWebView *)webView didFailNavigation:(WKNavigation *)navigation withError:(NSError *)error {
    if (error.code != NSURLErrorCancelled) [self fail:0];
}

- (void)webView:(WKWebView *)webView didFailProvisionalNavigation:(WKNavigation *)navigation withError:(NSError *)error {
    if (error.code != NSURLErrorCancelled) [self fail:0];
}

- (void)webViewWebContentProcessDidTerminate:(WKWebView *)webView { [self fail:0]; }
@end

void SXVideoClose(void) {
    if (!SXMovie) return;
    WKWebView *web = SXMovie.web;
    [SXMovie showNotice:nil];
    web.navigationDelegate = nil;
    [web.configuration.userContentController removeScriptMessageHandlerForName:@"sxVideo"];
    SXMovie = nil;
    [web pauseAllMediaPlaybackWithCompletionHandler:nil];
}

void SXVideoTiming(NSMutableDictionary *info) {
    SXEmbeddedPlayer *player = SXMovie;
    if (!player.web) return;
    info[@"video"] = @YES;
    info[@"position"] = @(player.position);
    info[@"duration"] = @(player.duration);
    info[@"playing"] = @(player.playing);
    if (player.notice.length) info[@"videoNotice"] = player.notice;
}

void SXVideoSeek(double seconds) {
    if (!SXMovie.started || SXMovie.failed || !isfinite(seconds) || seconds < 0 ||
        seconds >= SXMovie.duration || !SXCanPlay(SXMovie.web)) return;
    // A numeric JS argument, never a string interpolated from a response.
    [SXMovie.web callAsyncJavaScript:@"if(window.sxPlayer) window.sxPlayer.seekTo(at,true);"
        arguments:@{@"at":@(seconds)} inFrame:nil inContentWorld:WKContentWorld.pageWorld completionHandler:nil];
}

void SXVideoStart(id webView, NSString *identifier, NSString *origin) {
    SXVideoClose();
    if (![webView isKindOfClass:WKWebView.class]) return;
    WKWebView *web = webView;
    SXEmbeddedPlayer *player = [SXEmbeddedPlayer new];
    player.web = web;
    player.position = -1;
    SXMovie = player;
    NSString *installed = NSBundle.mainBundle.bundleIdentifier.lowercaseString;
    NSString *identity = [@"https://" stringByAppendingString:installed ?: @""];
    if (!installed.length || ![origin.lowercaseString isEqualToString:identity] ||
        [installed rangeOfString:@"[^a-z0-9.-]" options:NSRegularExpressionSearch].location != NSNotFound ||
        identifier.length != 11 ||
        [identifier rangeOfString:@"[^a-zA-Z0-9_-]" options:NSRegularExpressionSearch].location != NSNotFound) {
        [player fail:2];
        return;
    }
    player.origin = identity;
    web.navigationDelegate = player;
    web.scrollView.scrollEnabled = NO;
    [web.configuration.userContentController addScriptMessageHandler:player name:@"sxVideo"];
    [player showNotice:@"Conectando con YouTube…"];
    // No autoplay. A tap on YouTube's own play control initiates playback.
    // The string format has exactly two substitutions; both use strict allowlists.
    NSString *html = [NSString stringWithFormat:
        @"<!doctype html><html><head><meta name='viewport' content='width=device-width,initial-scale=1'>"
        "<meta name='referrer' content='strict-origin-when-cross-origin'>"
        "<style>html,body,#p{margin:0;width:100%%;height:100%%;background:#000;border:0}</style>"
        "</head><body><div id='p'></div><script>"
        "function emit(v){window.webkit.messageHandlers.sxVideo.postMessage(v)}"
        "function sample(event){const p=window.sxPlayer;if(!p||!p.getPlayerState)return;"
        "const state=event&&Number.isInteger(event.data)?event.data:p.getPlayerState();"
        "emit({state:state ?? -1,position:p.getCurrentTime() ?? -1,duration:p.getDuration() ?? 0})}"
        "function onYouTubeIframeAPIReady(){"
        "window.sxPlayer=new YT.Player('p',{width:'100%%',height:'100%%',videoId:'%@',"
        "playerVars:{playsinline:1,controls:1,autoplay:0,origin:'%@'},events:{"
        "onReady:sample,onStateChange:sample,onError:e=>emit({error:e.data})}});}"
        "document.addEventListener('visibilitychange',()=>{const p=window.sxPlayer;"
        "if(document.hidden&&p&&p.pauseVideo)p.pauseVideo()});"
        "setInterval(()=>{const p=window.sxPlayer;"
        "if(!document.hidden&&p&&p.getPlayerState&&p.getPlayerState()===1)sample()},250);"
        "</script><script src='https://www.youtube.com/iframe_api' onerror='emit({error:0})'></script></body></html>",
        identifier, identity];
    if (![web loadHTMLString:html baseURL:[NSURL URLWithString:[identity stringByAppendingString:@"/"]]])
        [player fail:0];
    __weak SXEmbeddedPlayer *weak = player;
    dispatch_after(dispatch_time(DISPATCH_TIME_NOW, 20*NSEC_PER_SEC), dispatch_get_main_queue(), ^{
        SXEmbeddedPlayer *current = weak;
        if (current && current == SXMovie && !current.ready && !current.failed) [current fail:0];
    });
}
