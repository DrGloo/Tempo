#import "TempoSourceTextRun.h"
#import <React/RCTFabricComponentsPlugins.h>
#import "TempoSourceTextRunComponentDescriptor.h"
#import <react/renderer/components/TempoSourceTextSpec/Props.h>
#import <react/renderer/components/TempoSourceTextSpec/RCTComponentViewHelpers.h>

using namespace facebook::react;

@interface TempoSourceTextRun () <RCTTempoSourceTextRunViewProtocol>

@end

@implementation TempoSourceTextRun {
  NSString *_text;
}

+ (ComponentDescriptorProvider)componentDescriptorProvider {
  return concreteComponentDescriptorProvider<
      TempoSourceTextRunComponentDescriptor>();
}

- (instancetype)initWithFrame:(CGRect)frame {
  if (self = [super initWithFrame:frame]) {
    static const auto defaultProps =
        std::make_shared<const TempoSourceTextRunProps>();
    _props = defaultProps;
  }
  return self;
}

- (void)updateProps:(Props::Shared const &)props
           oldProps:(Props::Shared const &)oldProps {
  const auto &oldViewProps =
      *std::static_pointer_cast<TempoSourceTextRunProps const>(_props);
  const auto &newViewProps =
      *std::static_pointer_cast<TempoSourceTextRunProps const>(props);

  if (newViewProps.text != oldViewProps.text) {
    NSString *text = [NSString stringWithUTF8String:newViewProps.text.c_str()];
    _text = text;
  }

  [super updateProps:props oldProps:oldProps];
}

+ (BOOL)shouldBeRecycled {
  return NO;
}

Class<RCTComponentViewProtocol> TempoSourceTextRunCls(void) {
  return TempoSourceTextRun.class;
}

@end
