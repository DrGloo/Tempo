#import <React/RCTUIManager.h>
#import <React/RCTViewManager.h>

@interface TempoSourceTextManager : RCTViewManager
@end

@implementation TempoSourceTextManager

RCT_EXPORT_MODULE(TempoSourceText)

- (UIView *)view {
  return [[UIView alloc] init];
}

@end

@interface TempoSourceTextRunManager : RCTViewManager
@end

@implementation TempoSourceTextRunManager

RCT_EXPORT_MODULE(TempoSourceTextRun)

- (UIView *)view {
  return nil;
}

@end
