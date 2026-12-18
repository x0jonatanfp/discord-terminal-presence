# Changelog

All notable changes to this project will be documented in this file. See [commit-and-tag-version](https://github.com/absolute-version/commit-and-tag-version) for commit guidelines.

## [1.7.3](https://github.com/x0jonatanfp/discord-terminal-presence/compare/v1.7.2...v1.7.3) (2026-12-18)

### Bug Fixes

* **probe:** cuenta como frente solo la sesión con algún agente ([4320500](https://github.com/x0jonatanfp/discord-terminal-presence/commit/4320500ba184677a55a8305dde7310c19c567e5f))

## [1.7.2](https://github.com/x0jonatanfp/discord-terminal-presence/compare/v1.7.1...v1.7.2) (2026-12-16)

### Bug Fixes

* **probe:** cuenta como trabajando al agente que espera un shell ([41eef16](https://github.com/x0jonatanfp/discord-terminal-presence/commit/41eef16dc9ae8b0261ad526d4d6ae230469c7cc8))

## [1.7.1](https://github.com/x0jonatanfp/discord-terminal-presence/compare/v1.7.0...v1.7.1) (2026-12-07)

### Bug Fixes

* **watcher:** reconecta con Discord aunque no cambie el estado ([06069c7](https://github.com/x0jonatanfp/discord-terminal-presence/commit/06069c701babab6cda52215bf8475b5bff866fd9))

## [1.7.0](https://github.com/x0jonatanfp/discord-terminal-presence/compare/v1.6.1...v1.7.0) (2026-12-04)

### Features

* **presence:** Working xN cuenta agentes trabajando y no sesiones ([723688f](https://github.com/x0jonatanfp/discord-terminal-presence/commit/723688fed7987df4fffb833c0822468d36a53bf3))

## [1.6.1](https://github.com/x0jonatanfp/discord-terminal-presence/compare/v1.6.0...v1.6.1) (2026-12-02)

### Bug Fixes

* **sessions:** descarta locks y sesiones anteriores al arranque del PC ([08936fb](https://github.com/x0jonatanfp/discord-terminal-presence/commit/08936fb15d17b65833b779301a1fa721fcf9e190))

## [1.6.0](https://github.com/x0jonatanfp/discord-terminal-presence/compare/v1.5.0...v1.6.0) (2026-12-01)

### Features

* **presence:** la tarjeta cuenta los frentes abiertos y los que trabajan ([1596a46](https://github.com/x0jonatanfp/discord-terminal-presence/commit/1596a46b6e62ee62bcfc610dcdca17f743426d40))

### Bug Fixes

* **presence:** la tarjeta se activa al conectar por SSH y no al entrar en tmux ([c48dfd9](https://github.com/x0jonatanfp/discord-terminal-presence/commit/c48dfd91bf605670e8f907dc4381e87c6dcb058e))

## [1.5.0](https://github.com/x0jonatanfp/discord-terminal-presence/compare/v1.4.0...v1.5.0) (2026-11-28)

### Features

* **probe:** la presencia ve al agente que trabaja en otra ventana de la sesión ([9fed89d](https://github.com/x0jonatanfp/discord-terminal-presence/commit/9fed89d94b1018c457658410f6e6cf1687030a9c))

## 1.4.0 (2026-11-14)

### Features

* actualiza la presencia en tiempo real ([7530067](https://github.com/x0jonatanfp/discord-terminal-presence/commit/75300675e81267ec7b8105fcc388b38331206232))
* **cli:** añade una demo de tools para los cuatro agentes ([0ef8202](https://github.com/x0jonatanfp/discord-terminal-presence/commit/0ef820298b00be608e47d2f064b610f879981615))
* migra el probe a hexagonal y lee tools de cuatro agentes ([8218c27](https://github.com/x0jonatanfp/discord-terminal-presence/commit/8218c2700cb491f794ee923ff1ee54f16d5cb284))
* **presence:** muestra emoji por categoría y Working.. ([ee1650b](https://github.com/x0jonatanfp/discord-terminal-presence/commit/ee1650be9d788b1a263d310a3161a44ca74b6691))
* **presence:** muestra la pestaña que está en Working entre varias abiertas ([4df4209](https://github.com/x0jonatanfp/discord-terminal-presence/commit/4df42091cc8549f177c9543e2cc1cf048ca05a4a))
* **presence:** pinta la tool en curso en la segunda línea ([7de6483](https://github.com/x0jonatanfp/discord-terminal-presence/commit/7de64833e123222f99980f5f12c4154dafb8949f))
* **probe:** deriva el estado del terminal en remoto ([137816c](https://github.com/x0jonatanfp/discord-terminal-presence/commit/137816c5427b586dabc894b592bea3154c6a717f))
* **probe:** deriva la tool pendiente de la transcripción ([4acc825](https://github.com/x0jonatanfp/discord-terminal-presence/commit/4acc825b3dcda71a575cd4f1dce7d49ec8a59123))
* **watcher:** publica el panel tmux activo en Discord ([7d4d856](https://github.com/x0jonatanfp/discord-terminal-presence/commit/7d4d856e769c1e9311b4b977823825a7057a5ec7))
* **windows:** ata la presencia a una pestaña de Windows Terminal ([4a7bb3f](https://github.com/x0jonatanfp/discord-terminal-presence/commit/4a7bb3ff2df8d7e3d0d9fb5415278d16ab1fac43))

### Bug Fixes

* **cli:** corrige el salto de línea del error de la demo ([4b88fe3](https://github.com/x0jonatanfp/discord-terminal-presence/commit/4b88fe36a071615dab4a36f73327f2aeb19c0735))
* **probe:** termina el watcher al cerrarse la conexión SSH ([d7b1432](https://github.com/x0jonatanfp/discord-terminal-presence/commit/d7b143217b358c482bce08a6d6f1602458101847))
* **terminal:** muestra el MOTD de Ubuntu al abrir la sesión SSH ([82232a6](https://github.com/x0jonatanfp/discord-terminal-presence/commit/82232a6ef2b648bf2d12b785ab3242e7a136e592))
