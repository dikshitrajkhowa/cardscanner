import "./globals.css";
import "./cropper.css";
// 1. Next.js natively handles all standard meta tags here
export const metadata = {
  title: "TCY CardScanner",
  description: "AI-powered business card scanner",
  manifest: "/manifest.json",
  icons: {
    apple: "/icon-192.png",
  },
  appleWebApp: {
    capable: true,
    statusBarStyle: "black-translucent",
    title: "Scanner",
  },
};

// 2. Viewport settings (like disabling zoom) belong in this specific export
export const viewport = {
  themeColor: "#09090b",
  width: "device-width",
  initialScale: 1,
  maximumScale: 1,
  userScalable: false,
};

// 3. Keep the body clean without hardcoding <head> tags
export default function RootLayout({ children }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}