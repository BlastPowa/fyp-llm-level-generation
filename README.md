# Reach the Door

Prototype for my final year project, *Large Language Models for Playable Level Generation and Difficulty Progression* 

## What it is for

This game is used to study how well large language models (LLMs) can design levels for a game. AI models are being used more and more to make game content, but it is not clear if the levels they make can actually be played, match what was asked for, or get harder when asked.

The game gives every model the same request, the same rules and the same objects, so their levels can be compared fairly. The game checks each level, then a person plays it and rates how hard it felt.

## How it works

A simple 2D platformer made with Phaser. You ask an AI model (Gemini, GPT or Claude) for a level, the game checks the reply against fixed rules, and then you play it: move, jump, avoid the lava and reach the door. Every reply is saved so the models can be compared on the same request.

## Running it

You need Windows, Python 3 and a browser.

1. Double-click `Start-Game.cmd`.
2. Add an API key in Settings.
3. Press Start, then New game.

## Folders

- `js/` – the game and its screens
- `server/` – the local Python server that calls the models and checks the levels
- `tests/` – tests that use saved replies, so no API calls are made
- `assets/`, `vendor/` – sprites and Phaser 3.90

## Tests

```
python -m unittest discover tests
```
