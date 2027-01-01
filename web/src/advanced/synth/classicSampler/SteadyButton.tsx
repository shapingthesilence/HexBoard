import { forwardRef, type ButtonHTMLAttributes } from "react";

/** A button that keeps the keyboard focus while it is `off`. A disabled one loses it, for example while a sound is sent. */
export const SteadyButton = forwardRef<HTMLButtonElement, Omit<ButtonHTMLAttributes<HTMLButtonElement>, "disabled"> & { off: boolean }>(
  function SteadyButton({ off, onClick, ...rest }, ref) {
    return <button ref={ref} type="button" {...rest} aria-disabled={off || undefined} onClick={off ? undefined : onClick}/>;
  });
