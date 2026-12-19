# Fitxatge · Adhoc Cultura

Aplicació web per registrar la jornada de l'equip. Cada persona fitxa des del mòbil o l'ordinador amb el seu PIN, i l'administració consulta, corregeix i exporta els registres.

* **Frontend:** React + Vite, publicat a GitHub Pages.
* **Base de dades:** Supabase (Postgres), pla gratuït.
* **Cost:** 0 €.

## Què fa

**Per a cada persona de l'equip**

* Fitxar entrada i sortida amb un PIN de 4 dígits.
* Iniciar i acabar pauses (es descompten del temps treballat).
* Afegir una nota al fitxatge: oficina, teletreball, sortida a projecte…
* Veure el temps treballat avui i l'historial de cada mes.
* Si s'oblida de fitxar la sortida, l'app ho detecta i li demana l'hora real i el motiu. El canvi queda registrat.

**Per a l'administració** (PIN de 6 dígits)

* **Ara:** qui treballa, qui és en pausa i qui és fora, en temps real.
* **Registres:** tots els fitxatges del mes, filtrables per persona. Es poden afegir i corregir.
* **Equip:** afegir persones, canviar el nom o el color, restablir el PIN, desactivar i reactivar.
* **Informes:** resum mensual, informe PDF amb una pàgina per persona i espai per signar, i exportació CSV per a Excel.
* **Canvis:** historial de totes les correccions, amb el valor anterior, el nou, qui l'ha fet i el motiu.

## Seguretat

* Les taules de la base de dades no es poden llegir ni escriure des del navegador. Tot passa per funcions del servidor que comproven la sessió.
* Els PIN es guarden xifrats (bcrypt). Ningú els pot consultar, només restablir.
* Després de 5 PIN incorrectes, l'accés queda bloquejat 10 minuts.
* Les sessions caduquen: 12 hores per a l'equip, 8 hores per a l'administració.
* Els fitxatges no s'esborren mai: s'arxiven. L'historial de canvis no es pot modificar.
* Les persones no s'esborren: es desactiven, perquè els registres de jornada s'han de conservar quatre anys.

---

## Posada en marxa

Calen uns 20 minuts. Necessites un compte de GitHub i un de Supabase (es pot crear amb el mateix compte de GitHub).

### 1. Crear la base de dades a Supabase

1. Entra a [supabase.com](https://supabase.com) i crea un projecte nou.
   * **Name:** `fitxatge-adhoc`
   * **Database password:** genera'n una i desa-la en un lloc segur.
   * **Region:** `West EU (Ireland)` o `Central EU (Frankfurt)`, perquè les dades quedin dins la UE.
2. Quan el projecte estigui llest, ves a **SQL Editor → New query**.
3. Obre el fitxer `supabase/schema.sql` d'aquest projecte, copia'n tot el contingut, enganxa'l i prem **Run**. Ha de sortir `Success. No rows returned`.
4. Ves a **Project Settings → API** (o **API Keys**) i apunta dos valors:
   * **Project URL**, del tipus `https://abcdefgh.supabase.co`
   * **Publishable key** o **anon public key**. És una clau pública: es pot posar al web sense problema, perquè la seguretat la fan les funcions del servidor.

> ⚠️ No facis servir mai la clau `service_role` o `secret` a l'app. Aquesta sí que és privada.

### 2. Crear el repositori a GitHub

1. Crea un repositori nou, per exemple `fitxatge`. Pot ser privat si tens GitHub Pro o una organització; si no, ha de ser públic (el codi no conté cap dada ni cap secret).
2. Puja-hi tot el contingut d'aquesta carpeta. Si fas servir la web de GitHub: **Add file → Upload files**, arrossega els fitxers i carpetes, i **Commit changes**.
   * Assegura't que la carpeta oculta `.github` també es puja. Si arrossegant no hi apareix, crea a mà el fitxer `.github/workflows/deploy.yml` amb **Add file → Create new file** i enganxa-hi el contingut.

### 3. Afegir les claus de Supabase com a secrets

Al repositori: **Settings → Secrets and variables → Actions → New repository secret**. Crea'n dos:

| Nom | Valor |
| --- | --- |
| `VITE_SUPABASE_URL` | la Project URL |
| `VITE_SUPABASE_ANON_KEY` | la Publishable key / anon key |

### 4. Activar GitHub Pages

1. **Settings → Pages → Build and deployment → Source:** tria **GitHub Actions**.
2. Ves a la pestanya **Actions**, obre **Publicar a GitHub Pages** i prem **Run workflow** (o fes qualsevol canvi al repositori).
3. En un o dos minuts, l'app és a `https://<el-teu-usuari>.github.io/fitxatge/`.

### 5. Primer accés

1. Obre l'app i entra a **Administració** amb el PIN `123456`.
2. L'app t'avisarà que l'has de canviar: tria'n un de 6 dígits que només coneguis tu.
3. A la pestanya **Equip**, afegeix cada persona amb el seu PIN de 4 dígits i comunica-l'hi en privat.
4. Comparteix l'enllaç amb l'equip. Al mòbil, des del navegador, poden fer **Afegir a la pantalla d'inici** perquè funcioni com una app.

---

## Ús diari

* **Fitxar:** obrir l'app → Fitxar → el teu nom → PIN → Fitxar entrada. La sessió es manté oberta 12 hores al mateix dispositiu, de manera que per a la sortida només cal obrir l'app.
* **Corregir un error:** l'administració va a **Registres**, clica el fitxatge, canvia les hores i escriu el motiu. Si la persona s'ha oblidat de fitxar un dia, **+ Afegir**.
* **Tancament de mes:** **Informes** → tria el mes → **Informe PDF** (imprimir o desar com a PDF) i/o **CSV / Excel**.
* **Algú ha oblidat el PIN o està bloquejat:** **Equip** → Editar → escriure un nou PIN. Això també el desbloqueja.

## Manteniment

* **Pausa de Supabase:** els projectes gratuïts es pausen si passen 7 dies sense cap ús. Amb l'ús diari no passa; després de vacances llargues, entra a supabase.com i prem **Restore**.
* **Còpia de seguretat:** el pla gratuït no inclou còpies automàtiques descarregables. Exporta el CSV cada mes i guarda'l a la carpeta compartida de l'equip.
* **Hores per considerar un fitxatge oblidat:** per defecte, 14. Es pot canviar a Supabase, **Table Editor → app_settings → max_open_hours**.
* **Actualitzar l'app:** qualsevol canvi pujat a la branca `main` es publica sol.
* **Actualitzar la base de dades:** si una versió nova porta un `schema.sql` actualitzat, torna'l a executar. No esborra cap dada.

## Treballar-hi en local (opcional)

```bash
npm install
cp .env.example .env.local   # i omple-hi les dues claus
npm run dev                  # http://localhost:5173
npm test                     # proves dels càlculs d'hores i del CSV
```

## Sobre el registre de jornada

L'obligació de registrar la jornada (article 34.9 de l'Estatut dels Treballadors) és vigent des del 2019. El Govern tramita un reial decret que exigirà un registre digital, amb pauses detallades, traçabilitat de cada canvi i accés remot per a la Inspecció de Treball. A desembre de 2026 encara cal confirmar-ne la publicació al BOE i la data d'entrada en vigor.

Aquesta eina segueix els principis del text en tramitació: registre personal i immediat de cada persona, pauses, correccions amb motiu i historial inalterable, conservació dels registres i informe mensual. Tot i així, és una eina interna feta a mida, sense certificació. Quan el reial decret sigui definitiu, convé revisar-la amb l'assessoria laboral, en particular pel que fa a l'accés de la Inspecció i la informació a la representació legal de les persones treballadores.

## Estructura del projecte

```
supabase/schema.sql          Base de dades, seguretat i funcions del servidor
src/App.jsx                  Pantalla d'accés
src/views/EmployeeView.jsx   Vista de cada persona
src/views/AdminView.jsx      Panell d'administració
src/views/AdminModals.jsx    Finestres per editar fitxatges, persones i PIN
src/lib/api.js               Connexió amb Supabase i missatges d'error
src/lib/time.js              Càlculs d'hores i formats
src/lib/export.js            Informe PDF i CSV
.github/workflows/deploy.yml Publicació automàtica a GitHub Pages
```
