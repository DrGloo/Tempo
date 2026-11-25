#pragma once

#include <react/renderer/components/TempoSourceTextSpec/EventEmitters.h>
#include <react/renderer/components/TempoSourceTextSpec/Props.h>
#include <react/renderer/components/TempoSourceTextSpec/States.h>
#include <react/renderer/components/view/ConcreteViewShadowNode.h>

namespace facebook::react {
extern const char TempoSourceTextRunComponentName[];

using TempoSourceTextRunShadowNode =
    ConcreteViewShadowNode<TempoSourceTextRunComponentName, TempoSourceTextRunProps,
                           TempoSourceTextRunEventEmitter, TempoSourceTextRunState>;
} // namespace facebook::react
