# Aqua Rush

Jeu de course nautique 3D dans le navigateur (Three.js, TypeScript, Vite).

Trois modes (sur l'eau, sous l'eau, dans le ciel) dans quatre lieux : Îles Tropicales, Port Moderne, Océan Sauvage et Monde Futuriste. 19 véhicules et montures à débloquer, un garage 3D pour les améliorer, des bonus (fusée, jetpack, bouclier, super vitesse).

Sous l'eau, croquer les bancs de poissons dorés remplit la jauge de frénésie ; dans les abysses, un requin géant prend le joueur en chasse.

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

`npm test` lance les tests de pilotage et simule des courses complètes. `npm run build` produit la version finale dans `dist`. Tout le décor est généré par le code ; `public/places` contient les vues des lieux affichées à l'accueil.
