# DATVAM AI

An AI-assisted data analysis prototype for exploring CSV and Excel datasets. Upload a dataset to review summary statistics, generate Gemini-powered insights, and build interactive charts.

## Features

- CSV and XLSX upload with dataset previews
- Summary statistics and data quality overview
- Gemini-generated analysis and chart suggestions
- Interactive visualizations and saved dashboard state

## Stack

React, TypeScript, Vite, Recharts, SheetJS, and the Gemini API.

## Run locally

1. Install Node.js (LTS).
2. Install dependencies:
   ```bash
   npm install
   ```
3. Create `.env.local` in the project root:
   ```env
   API_KEY=your_gemini_api_key
   ```
4. Start the development server:
   ```bash
   npm run dev
   ```
5. Open the local URL printed by Vite (the project config uses port 3000).

## Security and accuracy

This repository's Vite configuration exposes `API_KEY` to the client bundle at build time. Use only a restricted development key for local demos, never commit secrets, and route production API calls through a server that protects credentials. Review AI-generated analysis before relying on it.
