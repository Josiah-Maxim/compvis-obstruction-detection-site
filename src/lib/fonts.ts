import { IBM_Plex_Sans, IBM_Plex_Mono, Space_Grotesk } from "next/font/google";
export const fontSans = IBM_Plex_Sans({ subsets: ["latin"], weight: ["400", "500", "600"], variable: "--font-sans", display: "swap" });
export const fontMono = IBM_Plex_Mono({ subsets: ["latin"], weight: ["400", "500"], variable: "--font-mono", display: "swap" });
export const fontDisplay = Space_Grotesk({ subsets: ["latin"], weight: ["500", "700"], variable: "--font-display", display: "swap" });
export const fontVariables = `${fontSans.variable} ${fontMono.variable} ${fontDisplay.variable}`;
