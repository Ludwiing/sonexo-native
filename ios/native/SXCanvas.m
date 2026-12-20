// Touch navigation only changes the visible song map. All selection and
// transport actions still go through the Rust controller.
#import "SXBridge.h"
#import <objc/runtime.h>
@interface SXGestures : NSObject
@property(nonatomic,weak) UIView *canvas;
@property(nonatomic) CGFloat scale, dx, dy, turn, tilt;
@end
@implementation SXGestures
- (void)apply{
    UIView *v=self.canvas;
    CGFloat bound=MIN(v.bounds.size.width,v.bounds.size.height)*.38;
    self.dx=fmin(bound,fmax(-bound,self.dx));
    self.dy=fmin(bound,fmax(-bound,self.dy));
    CATransform3D m=CATransform3DIdentity;
    m.m34=-1./1400.;
    m=CATransform3DTranslate(m,self.dx,self.dy,0);
    m=CATransform3DRotate(m,self.tilt,1,0,0);
    m=CATransform3DRotate(m,self.turn,0,0,1);
    m=CATransform3DScale(m,self.scale,self.scale,1);
    v.layer.sublayerTransform=m;
}
- (void)pinch:(UIPinchGestureRecognizer *)g{
    self.scale=fmin(2.8,fmax(.65,self.scale*g.scale));g.scale=1;[self apply];
}
- (void)drag:(UIPanGestureRecognizer *)g{
    CGPoint p=[g translationInView:g.view];[g setTranslation:CGPointZero inView:g.view];
    if(g.numberOfTouches==2){self.dx+=p.x;self.dy+=p.y;}
    else if(g.numberOfTouches==1){
        self.turn+=p.x*.007;self.tilt=fmax(-.98,fmin(.98,self.tilt+p.y*.007));
    }
    [self apply];
}
- (void)reset:(id)sender{
    self.turn=self.tilt=self.dx=self.dy=0;self.scale=1;
    [UIView animateWithDuration:UIAccessibilityIsReduceMotionEnabled()?0:.24 animations:^{[self apply];}];
}
@end
void SXInstallGestures(UIView *map){
    static char k;
    SXGestures *g=[SXGestures new];g.canvas=map;g.scale=1;
    objc_setAssociatedObject(map,&k,g,OBJC_ASSOCIATION_RETAIN_NONATOMIC);
    [map addGestureRecognizer:[[UIPinchGestureRecognizer alloc]initWithTarget:g action:@selector(pinch:)]];
    UIPanGestureRecognizer *pan=[[UIPanGestureRecognizer alloc]initWithTarget:g action:@selector(drag:)];
    pan.maximumNumberOfTouches=2;[map addGestureRecognizer:pan];
    UITapGestureRecognizer *dbl=[[UITapGestureRecognizer alloc]initWithTarget:g action:@selector(reset:)];
    dbl.numberOfTapsRequired=2;[map addGestureRecognizer:dbl];
    map.clipsToBounds=YES;
}

@interface SXRootController : UIViewController
@end
@implementation SXRootController
- (BOOL)canBecomeFirstResponder {return YES;}
- (NSArray<UIKeyCommand *> *)keyCommands{
    NSArray *keys=@[@" ",@"/",UIKeyInputLeftArrow,UIKeyInputRightArrow,UIKeyInputEscape,@"l",@"m"];
    NSMutableArray *commands=[NSMutableArray array];
    for(NSString *k in keys){
        UIKeyModifierFlags flags=([k isEqual:@"l"]||[k isEqual:@"m"])?UIKeyModifierCommand:0;
        UIKeyCommand *c=[UIKeyCommand keyCommandWithInput:k modifierFlags:flags action:@selector(sxKey:)];
        [commands addObject:c];
    }
    return commands;
}
- (void)sxKey:(UIKeyCommand *)item{
    if(self.presentedViewController)return;
    NSNumber *tag=@{@" ":@4,@"/":@1,UIKeyInputLeftArrow:@5,UIKeyInputRightArrow:@6,UIKeyInputEscape:@10,@"l":@18,@"m":@17}[item.input];
    if([SXTrack()[@"video"] boolValue] && tag.integerValue!=10 && tag.integerValue!=18)return;
    if(tag) SXCall(@"tap",tag);
}
@end
