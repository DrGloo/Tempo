#pragma once

#include "TempoSourceTextRunShadowNode.h"

#include <react/renderer/componentregistry/ComponentDescriptorProviderRegistry.h>
#include <react/renderer/core/ConcreteComponentDescriptor.h>

namespace facebook::react {
using TempoSourceTextRunComponentDescriptor =
    ConcreteComponentDescriptor<TempoSourceTextRunShadowNode>;

void TempoSourceTextRunSpec_registerComponentDescriptorsFromCodegen(
    std::shared_ptr<const ComponentDescriptorProviderRegistry> registry);
} // namespace facebook::react
