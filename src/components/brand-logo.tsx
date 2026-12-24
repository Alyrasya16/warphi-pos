import Image from "next/image";

type BrandLogoProps = {
  name: string;
  variant?: "lockup" | "mark";
  className?: string;
  logoClassName?: string;
  iconContainerClassName?: string;
  imageClassName?: string;
  textClassName?: string;
};

export function BrandLogo({
  name,
  variant = "lockup",
  className = "",
  logoClassName = "h-8",
  iconContainerClassName = "",
  imageClassName = "",
  textClassName = "",
}: BrandLogoProps) {
  const isDefaultBrand = name.trim().toLowerCase() === "warphi";

  if (variant === "lockup" && isDefaultBrand) {
    return (
      <div className={`inline-flex items-center ${className}`}>
        <Image
          alt={name}
          className={`w-auto object-contain ${logoClassName}`}
          height={283}
          src="/brand/logo-warphi-text.png"
          width={1055}
        />
      </div>
    );
  }

  return (
    <div className={`inline-flex items-center gap-3 ${className}`}>
      <span
        className={`grid size-10 shrink-0 place-items-center rounded-xl bg-secondary ${iconContainerClassName}`}
      >
        <Image
          alt=""
          className={`size-9 object-contain ${imageClassName}`}
          height={694}
          src="/brand/logo-warphi-mark.png"
          width={619}
        />
      </span>
      <span className={`font-semibold tracking-wide ${textClassName}`}>
        {name}
      </span>
    </div>
  );
}
