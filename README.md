# Aqua Rush

Jeu de course nautique 3D dans le navigateur (Three.js, TypeScript, Vite).

## Jouer en local

Il faut [Node.js](https://nodejs.org) 22 ou plus récent. Sous Windows, double-cliquer sur `Jouer.bat`. Sinon :

```
npm install
npm run dev
```

## Commandes

| Touche | Action |
|---|---|
| Flèches ou ZQSD / WASD | Piloter |
| Maj en virage | Déraper, puis boost |
| Espace | Sauter ; en l'air : figure |
| X / C | Turbo / bonus |
| R / Échap | Se replacer / pause |

## Développement

`npm test` lance les tests de pilotage et simule des courses complètes. `npm run build` produit la version finale dans `dist`.
