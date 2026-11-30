import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: { default: "Vismay Bhargav", template: "%s | Vismay Bhargav" },
  description: "Vismay Bhargav’s portfolio in a MuJoCo simulation.",
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
