import * as React from "react";
import { Slot } from "radix-ui";
import { cva, type VariantProps } from "class-variance-authority";
import { cn } from "@/lib/utils";
import { Spinner } from "./spinner";

const buttonVariants = cva(
  [
    "relative inline-flex shrink-0 items-center justify-center gap-1.5 whitespace-nowrap select-none",
    "rounded-md text-sm font-medium tracking-[-0.005em]",
    "transition-[background-color,color,box-shadow,transform,opacity] duration-150 ease-out",
    "focus-ring disabled:pointer-events-none disabled:opacity-50 aria-busy:pointer-events-none",
    "active:scale-[0.98] [&_svg]:pointer-events-none [&_svg]:size-4 [&_svg]:shrink-0",
  ],
  {
    variants: {
      variant: {
        primary:
          "bg-accent text-accent-foreground [box-shadow:inset_0_1px_0_rgb(255_255_255/0.14),var(--elevation-xs)] hover:bg-accent-hover",
        secondary:
          "border border-border-strong bg-surface text-foreground shadow-xs hover:bg-surface-2",
        outline: "border border-input bg-transparent text-foreground hover:bg-surface-2",
        ghost: "text-muted hover:bg-surface-2 hover:text-foreground aria-[current=page]:text-foreground",
        soft: "bg-accent-soft text-accent-text hover:bg-[color-mix(in_oklab,var(--accent-soft),var(--accent)_8%)]",
        destructive:
          "bg-danger text-danger-foreground shadow-xs hover:bg-[color-mix(in_oklab,var(--danger)_88%,black)]",
        "destructive-ghost": "text-danger hover:bg-danger-soft",
        link: "h-auto! px-0! text-accent-text underline-offset-4 hover:underline active:scale-100",
      },
      size: {
        xs: "h-6 rounded-sm px-2 text-xs [&_svg]:size-3.5",
        sm: "h-7 px-2.5 text-xs",
        md: "h-8 px-3",
        lg: "h-10 px-4 text-base",
        icon: "size-8",
        "icon-sm": "size-7 [&_svg]:size-3.5",
        "icon-xs": "size-6 rounded-sm [&_svg]:size-3.5",
        "icon-lg": "size-10",
      },
    },
    defaultVariants: { variant: "secondary", size: "md" },
  },
);

export interface ButtonProps
  extends React.ButtonHTMLAttributes<HTMLButtonElement>,
    VariantProps<typeof buttonVariants> {
  asChild?: boolean;
  loading?: boolean;
}

function Button({
  className,
  variant,
  size,
  asChild = false,
  loading = false,
  disabled,
  children,
  type,
  ...props
}: ButtonProps & { ref?: React.Ref<HTMLButtonElement> }) {
  const Comp = asChild ? Slot.Root : "button";
  return (
    <Comp
      data-slot="button"
      data-focus-ring
      className={cn(buttonVariants({ variant, size }), className)}
      disabled={asChild ? undefined : disabled || loading}
      aria-busy={loading || undefined}
      type={asChild ? undefined : (type ?? "button")}
      {...props}
    >
      {asChild ? (
        children
      ) : (
        <>
          {loading && (
            <span className="absolute inset-0 flex items-center justify-center">
              <Spinner />
            </span>
          )}
          <span className={cn("inline-flex items-center gap-[inherit]", loading && "invisible")}>
            {children}
          </span>
        </>
      )}
    </Comp>
  );
}

export { Button, buttonVariants };
