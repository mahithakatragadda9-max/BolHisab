# BolHisab – AI-Powered Voice-First Bookkeeping Assistant

**Your business. Your language. Your voice.**

<sub>🚀 **Live Application:** https://client-nine-pink-69.vercel.app</sub>

BolHisab is an AI-powered bookkeeping assistant designed to simplify everyday business management for Kirana stores and small retailers in India.

It combines conversational AI, voice-based transaction recording and a simple business dashboard to help shopkeepers manage sales, customer credit, payments and inventory without complicated accounting workflows.

Our goal is to make digital bookkeeping accessible through natural voice interaction.

## The Problem

Small retailers often depend on notebooks, calculators and manual records to manage daily business operations.

This leads to:
- Difficulty maintaining accurate sales records.
- Challenges tracking customer credit and outstanding balances.
- Manual inventory management.
- Time-consuming transaction recording.
- Language and usability barriers in traditional accounting software.

## Our Solution

BolHisab brings bookkeeping and AI-powered voice interaction together in one platform.

With AIRA, its conversational voice assistant, and a dedicated voice transaction workflow, shopkeepers can interact naturally with their business records.

## Key Features

### AIRA – AI Voice Assistant
- Real-time voice-to-voice interaction.
- Powered by Google Gemini Live API.
- Conversational support for English, Telugu and Hindi.
- Designed for multilingual business interactions.

### Voice-Based Transaction Recording
- Record transactions through audio.
- Convert speech into text.
- Understand transaction intent and extract relevant details.
- Preview transaction information before saving.
- Require explicit confirmation before recording a sale.

### Business Dashboard
- Today's sales overview.
- Outstanding customer credit.
- Payment summaries.
- Active customer information.
- Recent transactions.

### Customer Management
- Maintain customer records.
- View customer information.
- Track outstanding balances.

### Credit Ledger
- Organize customer credit information.
- Track balances and payment records.

### Inventory Management
- Maintain product information.
- Monitor available stock.
- Identify low-stock products.

## Technology Stack

| Component | Technology |
|---|---|
| Frontend | React, TypeScript, Vite |
| Backend | Node.js, Express.js, TypeScript |
| Database | SQLite |
| AI | Google Gemini API, Gemini Live API |
| Containerization | Docker, Docker Compose |
| Frontend Hosting | Vercel |
| Backend Hosting | Render |

## Architecture

```text
             SHOPKEEPER
                  |
                  v
          BOLHISAB FRONTEND
          React + TypeScript
                  |
          +-------+-------+
          |               |
          v               v
      AIRA VOICE      BUSINESS DASHBOARD
      Gemini Live     Sales / Credit
          |           Customers / Inventory
          |               |
          +-------+-------+
                  |
                  v
             EXPRESS API
                  |
                  v
               SQLITE
```

## Project Structure

```text
BolHisab/
│
├── client/
│   ├── src/
│   ├── public/
│   ├── Dockerfile
│   └── package.json
│
├── server/
│   ├── src/
│   ├── Dockerfile
│   ├── .env.example
│   └── package.json
│
├── docker-compose.yml
├── .gitignore
└── README.md
```

## Getting Started

### Prerequisites

- Node.js and npm
- Git
- Docker Desktop (optional, for Docker setup)
- Google Gemini API key (for Gemini-powered features)

### Clone the repository

```bash
git clone https://github.com/mahithakatragadda9-max/BolHisab.git
cd BolHisab
```

### Configure environment variables

Navigate to the `server` directory:

```bash
cd server
```

Install backend dependencies:

```bash
npm install
```

Create a `.env` file using `.env.example` as a reference.

```env
GEMINI_API_KEY=your_gemini_api_key
GEMINI_MODEL=your_supported_gemini_model
PORT=4000
```

Keep your API key private. Never commit `.env` to GitHub.

### Run Locally Without Docker

**1. Start the backend**

From the `server` directory:

```bash
npm run dev
```

The backend runs on:

`http://localhost:4000`

**2. Start the frontend**

Open a second terminal from the project root:

```bash
cd client
npm install
npm run dev
```

Open the application at:

`http://localhost:5173`

The Vite development proxy forwards `/api` requests to the local backend.

The SQLite database is initialized automatically when the backend starts.

### Run with Docker

From the project root:

```bash
docker compose up --build
```

Open the frontend at:

`http://localhost:3000`

The backend runs inside the Docker Compose network.

To stop the containers:

```bash
docker compose down
```

## Deployment

BolHisab is deployed using:

- **Frontend:** Vercel
- **Backend:** Render
- **Database:** SQLite

The deployed frontend communicates with the backend through the configured API endpoint.

**Live Application:**

https://client-nine-pink-69.vercel.app

## Current Development Status

BolHisab is an evolving prototype.

**Implemented**
- Business dashboard.
- Customer management.
- Credit ledger.
- Inventory management.
- Voice transaction recording and preview.
- Explicit transaction confirmation workflow.
- AIRA live voice interaction.

**Planned enhancements**
- Extend AIRA's integration with business-data APIs.
- Enable end-to-end voice-driven transaction execution through AIRA.
- Add transaction correction, cancellation and recovery workflows.
- Improve multilingual speech testing.
- Expand analytics and business insights.
- Strengthen production security and data backup.

## Vision

We envision a future where small business owners can manage their daily operations simply by speaking in their preferred language.

BolHisab aims to reduce the complexity of bookkeeping and make AI-powered business assistance accessible to everyday retailers.

**BolHisab – Speak. Record. Track. Grow.**

## Project Links

- **GitHub:** https://github.com/mahithakatragadda9-max/BolHisab
- **Live Application:** https://client-nine-pink-69.vercel.app
- **Demo Video:** https://youtu.be/3TdTrlZoc60

## Author

**Mahitha Katragadda**

B.Tech – Computer Science and Engineering (AI & ML)  
Anil Neerukonda Institute of Technology & Sciences (ANITS)
