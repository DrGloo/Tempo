import { chatPetLayers } from "@drgloo/shared/chatPet";
import type { SVGProps } from "react";

export function ChatPetArt({
  kind,
  color,
  pose,
  accessory,
  look,
  ...props
}: SVGProps<SVGSVGElement> & Parameters<typeof chatPetLayers>[0]) {
  const art = chatPetLayers({ kind, color, pose, accessory, ...(look ? { look } : {}) });
  return (
    <svg {...props} viewBox="0 0 100 100" overflow="visible" xmlns="http://www.w3.org/2000/svg">
      {art.body.map((layer) => (
        <path
          key={layer.d}
          fill={layer.fill}
          stroke={layer.stroke}
          strokeWidth={layer.stroke ? 3 : undefined}
          d={layer.d}
        />
      ))}
      <path
        fill={art.eyes.fill}
        fillRule="evenodd"
        d={art.eyes.d}
        transform={`translate(${art.eyeShift} 0)`}
      />
    </svg>
  );
}
