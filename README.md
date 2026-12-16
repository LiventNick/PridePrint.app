<p align="center">
  <img src="printtools.svg" alt="PridePrint.app Logo" width="128" />
</p>

# Nick's Pride Print Shop

A client-side suite of PDF tools designed specifically for print shop workflows. It operates entirely in the browser, meaning files are processed securely on your machine without being uploaded to any external servers.

## If you enjoyed the tool, please consider
[![ko-fi](https://ko-fi.com/img/githubbutton_sm.svg)](https://ko-fi.com/S3M721DHOW)

## Tools Included

### 1. Poster Optimizer
A dedicated tool to prepare Canva "PDF Print" exports for regular office printers.
- **1-up (Standard):** Scales the poster down slightly to ensure the printer's natural margins do not cut off the artwork.
- **2-up (Side-by-Side):** Places two posters next to each other on a single landscape sheet.
- **Paper Sizes:** Letter, Legal or A4.
- **Advanced Rasterization:** Bypasses vector rendering glitches (such as white hairlines between Canva shapes) by completely flattening the PDF at ~300 DPI prior to scaling.

### 2. Button Printer
A tool designed to generate print-ready sheets for physical button makers.
- **True Cut Size:** Separates the button's visible front from the larger cut circle that wraps around the edge, with typical cut sizes filled in for each button size (and editable for your machine).
- **Full Bleed or Front Face Artwork:** Per image, art can fill the whole cut circle, or fit the visible front so a design shows completely. The wrap-around edge can be white, a solid colour, or an extension of the artwork's own edge.
- **Design Template:** Download a PNG/SVG template (300 DPI) marking the cut line, visible front and text safe zone, to hand to whoever is designing.
- **High-Visibility Cut Guides:** A dual-stroke (black and white) circle at the cut diameter, visible on any background. The live preview also shows a dashed front-face guide that is never printed.
- **Packing:** Automatically fits as many buttons as possible on Letter, A4 or Legal, with optional staggered (honeycomb) rows to fit more. Shows buttons per sheet and total sheets.
- **Copies per Image**, a **print scale check** ruler on every sheet, cropping, image URLs, and paste from clipboard (Ctrl+V).

## Tech Stack
- **Framework:** React + Vite
- **Language:** TypeScript
- **Routing:** React Router DOM
- **PDF Generation:** `pdf-lib`
- **PDF Rasterization:** `pdfjs-dist`
- **Styling:** Vanilla CSS (Modern glassmorphism and dark mode)
- **Icons:** `lucide-react`
- **Drag & Drop:** `@dnd-kit`

## Local Development

To run this project on your local machine:

1. **Install dependencies:**
   ```bash
   npm install
   ```

2. **Start the development server:**
   ```bash
   npm run dev
   ```

3. **Build for production:**
   ```bash
   npm run build
   ```

## Cloudflare Pages Deployment

This app is designed to be easily deployed as a static site using Cloudflare Pages.

1. Push this repository to GitHub.
2. Go to your Cloudflare Dashboard -> **Pages**.
3. Click **Connect to Git** and select your repository.
4. Use the following build settings:
   - **Framework preset:** Vite
   - **Build command:** `npm run build`
   - **Build output directory:** `dist`
5. Click **Save and Deploy**. Cloudflare will automatically build and host the application.
