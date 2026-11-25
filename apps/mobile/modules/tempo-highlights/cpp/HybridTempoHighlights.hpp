#pragma once

#include "HybridTempoHighlightsSpec.hpp"

namespace margelo::nitro::tempohighlights {

class HybridTempoHighlights : public HybridTempoHighlightsSpec {
public:
  HybridTempoHighlights() : HybridObject(TAG) {}

  std::optional<std::shared_ptr<ArrayBuffer>> tokenize(SourceText source,
                                                       double language) override;
};

} // namespace margelo::nitro::tempohighlights
