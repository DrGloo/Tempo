// The production icon, as GitHub shows the Tempo app, whatever this build's channel.
import appIconUrl from "../../../../assets/prod/tempo-black-web-apple-touch-180.png";

export function TempoAppIcon(props: { readonly className?: string }) {
  return <img src={appIconUrl} alt="" className={props.className} />;
}
