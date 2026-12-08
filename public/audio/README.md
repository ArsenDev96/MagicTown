# public/audio/

Every sound in the game is generated in the browser by `src/audio/`, so this folder holds no
audio files today. It is the place for recorded or licensed sounds added later. The build copies
it unchanged to `dist/audio/`.

```
public/audio/sfx/        short effects (footsteps, pickups, snowballs, ...)
public/audio/ambience/   looping beds and ambient one-shots
public/audio/music/      music loops
```

To use a file instead of a generated effect, give its sound an optional `files` list in
`src/audio/sounds.ts`. Each file becomes one variant:

```ts
'step-snow': def({ ..., files: ['audio/sfx/step-snow-1.ogg', 'audio/sfx/step-snow-2.ogg'] }),
```

The files are fetched and decoded once, then cached (`AudioEngine.loadFile`). If one can't be
loaded, the generated sound is used.

Guidelines:

- **Format:** Ogg Vorbis or AAC/M4A. Use mono for effects, 22–32 kHz is enough. Effects should
  be well under 50 kB each.
- **Loops:** make them seamless, with no fade in or out.
- **Total size:** keep the whole folder under 3 MB.
- **Attribution:** record every file in `docs/AUDIO-ATTRIBUTION.md` (file name, creator,
  source URL, licence, modifications). Use only original, CC0 or otherwise clearly licensed
  audio.
