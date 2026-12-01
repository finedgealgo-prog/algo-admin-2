import type React from "react";

interface MobileNumberInputProps {
  value: string;
  onChange: (value: string) => void;
  id?: string;
  name?: string;
}

export default function MobileNumberInput({
  value,
  onChange,
  id = "mobile",
  name = "mobile",
}: MobileNumberInputProps) {
  const handleChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const digits = e.target.value.replace(/\D/g, "").slice(0, 10);
    onChange(digits);
  };

  return (
    <div className="control">
      <span className="prefix">+91</span>
      <input
        type="tel"
        inputMode="numeric"
        id={id}
        name={name}
        value={value}
        onChange={handleChange}
        placeholder="Phone Number"
        maxLength={10}
        autoComplete="tel-national"
      />
    </div>
  );
}
