# Underdog Bet

A real-time multiplayer betting game built with Node.js, Socket.IO, and React.

## Features

- **Real-time multiplayer gaming** using Socket.IO
- **Game lobby system** for creating and joining games
- **Player reconnection** support with 5-minute timeout
- **Matchmaker schedule** - every Player orders the Categories into a Skillset, and the Matchmaker pairs a Favorite with an Underdog for each Challenge
- **Betting** - everyone bets Points on each Challenge at the Host's odds

## How a game runs

1. **The Host creates a game** with 2 or more Categories and a number of Challenges in each
2. **Players join** and each saves a **Skillset**: their own order of the Categories, strongest first (Skill #1, #2…)
3. **The Host makes a schedule** in the Matchmaker and saves it, then starts the game
4. **Each Challenge**: the Host sets the Underdog's odds and starts it, everyone bets, the Host locks bets and confirms the winner
5. **The Host finishes the game** once every scheduled Challenge is played or abandoned, and the Winner screen shows the standings

### Betting rules
- **Bets are limited to your Points**: a Player can never bet more than they hold (optionally capped by the game's Max Bet)
- **Safety Net** (configurable, default 10): losses stop at the Safety Net, so nobody can bust out of betting. A Player at the Safety Net can still bet everything risk-free. Set it to 0 to allow busting.
- **Payouts**: a winning bet gains the stake × the odds; a losing bet loses the stake (stopping at the Safety Net). A Bounty can add Points for the Challenge winner.

The vocabulary (Challenge, Points, Safety Net, Skillset, Character…) is the same in the code as on screen.

## Getting Started

### Prerequisites

- Node.js (v18 or higher)
- npm

### Installation

1. Clone the repository
2. Install all dependencies:
   ```bash
   npm run install:all
   ```

### Running the Application Locally

1. **Start both server and client in development mode:**
   ```bash
   npm run dev
   ```
   This starts the server on port 3001 and client on port 5173

2. **Open your browser** and navigate to `http://localhost:5173`

### Running the Tests

```bash
npm test
```

Runs both suites: server game-rule unit tests and a full-game Socket.IO
integration test (Node's built-in test runner), and client invariant tests
for the matchmaker solver and the standings order (vitest). Tests are kept at
the protocol/pure-logic layers only, so they should survive UI iteration.

### Running Server and Client Separately

1. **Start the server:**
   ```bash
   npm run server:dev
   ```
   Server runs on port 3001

2. **Start the client:**
   ```bash
   npm run client:dev
   ```
   Client runs on port 5173

## Deployment to Heroku

### Prerequisites

- Heroku CLI installed
- Git repository set up

### Deployment Steps

1. **Create a new Heroku app:**
   ```bash
   heroku create your-app-name
   ```

2. **Set environment variables (optional):**
   ```bash
   heroku config:set NODE_ENV=production
   ```

3. **Deploy to Heroku:**
   ```bash
   git add .
   git commit -m "Prepare for Heroku deployment"
   git push heroku main
   ```

4. **Open your app:**
   ```bash
   heroku open
   ```

### How Deployment Works

- Heroku runs `npm install` to install dependencies
- The `heroku-postbuild` script builds your React app
- The `start` script starts the server
- The server serves both the API and the built React files
- Socket.IO connections work seamlessly in production

## Game Flow

1. **Create or Join a Game** from the home page
2. **Wait in the lobby** for other players to join
3. **Start the game** when ready (minimum 2 players)
4. **Play the scheduled Challenges**, betting on each
5. **Track Points** on the standings (losses stop at the game's Safety Net)

## API Endpoints

- `GET /api/games` - List all active games
- `GET /api/games/:id` - The whole game state, current Challenge included
- `POST /api/games/:id/schedule` - Save a Matchmaker schedule (lobby only)
- `GET /api/games/:id/points` - Get player points for a game
- `DELETE /api/games/:id` - Delete a game (the Game Manager)

## Socket.IO Protocol

The protocol is state, not events. Whenever a game changes, the server
sends the **whole game** to everyone in it, current Challenge included, and
every client renders whatever that state says. Joining, rejoining and
watching all answer with the same full state, so a refreshed page or a
phone waking from sleep is simply up to date.

The live Challenge lives in the game as `game.challenge`: `null` between
Challenges, otherwise `{ id, number, category, name, options, contestants,
odds, bets, betsLockAt, result }`. `result` is `null` while the Challenge is
live and holds the winner and payouts once confirmed, until the host moves
on. The saved schedule is `game.schedule` (each entry: `number, category,
name, highId, lowId, highSkill, lowSkill, gap, played, skipped`), and each
Player's Skillset is in `game.playerSkillsets`. Every client receives every
bet; the UI hides the contestants' amounts.

### Client to Server:
- `createGame` - Create a new game
- `joinGame` / `rejoinGame` - Join a game, or come back to it
- `watchGame` - Watch without a seat (the TV screen)
- `gameAction` - Everything else: `saveSkillset`, `setCharacter`,
  `removePlayer`, `saveSchedule`, `startGame`, `startChallenge`,
  `abandonChallenge`, `placeBet`, `lockBets`, `cancelChallenge`,
  `confirmWinner`, `dismissResult`, `finishGame`

### Server to Client:
- `gameCreated` / `gameJoined` - The full game state, plus who you are
- `gameStateUpdate` - The full game state, after any change
- `removedFromGame` - You were removed by the host
- `error` - Something was refused

## Technologies Used

- **Backend:** Node.js, Express, Socket.IO
- **Frontend:** React, Vite
- **Styling:** CSS with modern design principles
- **Real-time Communication:** Socket.IO for live game updates

## Development

The application uses a modern development setup with:
- Hot reloading for both client and server
- Concurrent development servers
- Modern ES6+ JavaScript features
- Responsive design for mobile and desktop

## License

This project is open source and available under the MIT License.
