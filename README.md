# Klientdesk

Projektdesk för Lennox kundarbete, byggd på Microsoft 365.

- **Alla kunder**: veckans möten, öppna och försenade åtgärder, nästa möte, kommentarer från Teams och om veckouppdateringen är postad.
- **En sida per kund**: kommande möten, åtgärder, kundens SharePoint-mappar och senast ändrade filer, filsök, kommentarer från Teams och veckouppdateringen.
- **Varje måndag kl. 08:00, automatiskt**: en Word-dagordning per kundmöte sparas i kundens mapp, och en veckouppdatering postas i varje kunds Teams-kanal med veckans möten, länkar till dagordningarna och alla öppna åtgärder per ansvarig.
- **Tid från Fortnox**: tid kvar av månadens timmar per kund och hur mycket var och en har lagt. Siffrorna hämtas från Fortnox varje timme på vardagar och står också i måndagens veckouppdatering.
- **Publicitet**: en medietracker per kund och en sammanställning för alla kunder, med medium, rubrik, datum, länk, webb/print, räckvidd, annonsvärde, PDF och kampanj. Går att sortera och filtrera på tid, kampanj och typ. Nya artiklar hämtas från Retriever varje timme och aviseras i kundens Teams-kanal.
- **Månadsrapport**: en rapport per kund och månad med tid per person från Fortnox, åtgärder som blev klara, möten och publicitet. Den går att redigera direkt i Klientdesk och laddas ner som Word eller PDF. När den markeras som klar sparas den som Word i kundens mapp.
- **I Teams**: varje kanal har kundens åtgärdslista som flik, där vem som helst kan ändra status. Svar på veckouppdateringen syns i Klientdesk och kan göras om till åtgärder med ett klick.

Adress: **https://gabekarp.github.io/lennox-client-desk/**

## Så hänger det ihop

| Del | Var | Vad |
|---|---|---|
| Webbappen | GitHub Pages (`index.html`, `core.js`, `config.js`) | Du loggar in med ditt Microsoft-konto. Appen läser och skriver direkt i Microsoft 365 och sparar inget någon annanstans. |
| Kundmappar och dagordningar | SharePoint, en mapp per kund | Dagordningarna hamnar i en undermapp, standard `Dagordningar`. |
| Åtgärder | En SharePoint-lista per kund, ”Åtgärder – Kundnamn” | Skapas automatiskt. Läggs som flik i kundens Teams-kanal. |
| Inställningar | `Kundmappen/_klientdesk/config.json` | Team, domäner, kanaler och webhooks. Ändras i appen under Inställningar. |
| Måndagsjobbet | GitHub Actions (`.github/workflows/monday.yml`, `automation/monday.mjs`) | Läser kalendern, skapar dagordningar, postar uppdateringarna och skriver resultatet i `_klientdesk/state.json`. |
| Tid | Fortnox → GitHub Actions (`.github/workflows/fortnox.yml`, `automation/fortnox.mjs`) → `_klientdesk/tid.json` | Varje timme på vardagar summeras rapporterad tid per kund och person för förra och den här månaden. De senaste 13 månaderna sparas, så att månadsrapporterna har tiden. |
| Månadsrapporter | `_klientdesk/rapporter`, en fil per kund och månad | Redigeras i appen. När en rapport markeras som klar sparas en Word-fil i kundens mapp, standard `Rapporter`. |
| Publicitet | Retriever-flöden → GitHub Actions (`.github/workflows/media.yml`, `automation/media.mjs`) → SharePoint-listan ”Publicitet – Kundnamn” | Varje timme 06–22 läses kundernas flöden. Nya artiklar sparas och aviseras i kundens kanal. |
| Postning i Teams | En Workflows-webhook per kanal | Microsoft tillåter inte att ett automatiskt jobb postar vanliga kanalmeddelanden direkt, så inlägget går via kanalens arbetsflöde och visas som ”Gabe Karp via Workflows”. |

## Installation

Räkna med ungefär en timme första gången. Steg 2 och 3 kräver en administratör i Lennox Microsoft 365 (eller att IT gör dem).

### 1. GitHub Pages

1. Repot är privat, och då kräver GitHub Pages **GitHub Pro** (eller ett Team-konto). Uppgradera under *Settings → Billing and plans* om det behövs.
2. I repot: **Settings → Pages → Build and deployment → Source: GitHub Actions**.
3. Under **Actions** kör du **Publicera Klientdesk** (eller gör en ändring i `config.js`). Efter en minut finns appen på adressen ovan, med exempeldata tills steg 4 är klart.

Själva sidan går att nå för alla som har adressen, men den innehåller ingen kunddata. Allt hämtas först efter inloggning med ett Lennox-konto.

### 2. Appregistrering för webbappen: ”Klientdesk”

I **entra.microsoft.com → Appregistreringar → Ny registrering**:

1. Namn: `Klientdesk`. Kontotyper: **endast den här organisationskatalogen**.
2. Omdirigerings-URI: **Ensidesprogram (SPA)**, `https://gabekarp.github.io/lennox-client-desk/`
3. **API-behörigheter → Lägg till → Microsoft Graph → Delegerade behörigheter**:

   | Behörighet | Varför |
   |---|---|
   | `User.Read` | Ditt namn och din e-post |
   | `Calendars.Read` | Veckans möten |
   | `Files.ReadWrite.All` | Kundmappar, dagordningar, inställningsfilen |
   | `Sites.Manage.All` | Skapa och uppdatera kundernas åtgärdslistor |
   | `Team.ReadBasic.All`, `Channel.ReadBasic.All` | Välja kanal per kund |
   | `ChannelMessage.Read.All` | Läsa svaren på veckouppdateringen |
   | `ChannelMessage.Send` | ”Posta nu” från appen |

4. Klicka **Bevilja administratörsmedgivande**.
5. Kopiera **Program-ID (klient)** och **Katalog-ID (klientorganisation)** till `config.js` (steg 4).

Appen agerar bara som den som är inloggad och kommer inte åt något den personen inte redan kan öppna.

### 3. Appregistrering för måndagsjobbet: ”Klientdesk – måndagsjobb”

Jobbet körs utan att någon är inloggad, så det behöver en egen registrering med en hemlighet:

1. **Ny registrering**: `Klientdesk – måndagsjobb`, endast den här organisationskatalogen, ingen omdirigerings-URI.
2. **Certifikat och hemligheter → Ny klienthemlighet**. Välj 24 månader och notera slutdatumet. Kopiera *värdet* direkt, det visas bara en gång.
3. **API-behörigheter → Microsoft Graph → Programbehörigheter**:
   - `Calendars.Read`: läsa kalendern i `calendarUser`.
   - `Sites.Selected`: ger ingen åtkomst förrän den beviljas för en enskild webbplats (nästa punkt).

   Klicka **Bevilja administratörsmedgivande**.
4. **Ge jobbet skrivbehörighet till kundwebbplatsen, och bara den.** En administratör gör det i [Graph Explorer](https://developer.microsoft.com/graph/graph-explorer):
   - `GET https://graph.microsoft.com/v1.0/sites/lennox.sharepoint.com:/sites/Kunder`. Kopiera `id`.
   - `POST https://graph.microsoft.com/v1.0/sites/{id}/permissions` med:
     ```json
     { "roles": ["write"],
       "grantedToIdentities": [{ "application": { "id": "<måndagsjobbets program-ID>", "displayName": "Klientdesk – måndagsjobb" } }] }
     ```
5. **Rekommenderat:** begränsa kalenderbehörigheten till din brevlåda. `Calendars.Read` som programbehörighet gäller annars alla brevlådor i organisationen. Exchange-administratören kan begränsa den med *RBAC for Applications* eller `New-ApplicationAccessPolicy -AppId <program-ID> -PolicyScopeGroupId gabe@lennoxpr.se -AccessRight RestrictAccess`.

Lägg sedan in tre hemligheter i GitHub under **Settings → Secrets and variables → Actions → New repository secret**:

| Namn | Värde |
|---|---|
| `AZURE_TENANT_ID` | Katalog-ID |
| `AZURE_CLIENT_ID` | Måndagsjobbets program-ID |
| `AZURE_CLIENT_SECRET` | Hemlighetens värde |

Hemligheten läggs aldrig i en fil i repot.

### 4. Fyll i `config.js`

Öppna `config.js` i GitHub, klicka på pennan och fyll i:

```js
clientId:      '…',                                         // från steg 2
tenantId:      '…',
siteUrl:       'https://lennox.sharepoint.com/sites/Kunder', // webbplatsen med kundmapparna
library:       '',                                          // tomt = standardbiblioteket
clientsFolder: 'Kunder',                                    // mappen med en mapp per kund
calendarUser:  'gabe@lennoxpr.se',
mondayTime:    '08:00',
```

Spara (”Commit changes”). Appen publiceras om automatiskt.

### 5. Första inloggningen

Öppna appen och logga in. Klientdesk skapar en åtgärdslista per kund och sparar inställningarna i SharePoint. Under **Inställningar**:

1. **Team**: kollegorna som ansvarar för åtgärder.
2. **Kunder**: för varje kund anger du
   - **e-postdomäner**, t.ex. `kund.se`, så att möten kopplas till rätt kund automatiskt
   - **ord i mötesrubriker**, för interna möten om kunden
   - **Teams-kanal**
   - **Workflows-webhook**, se nästa steg.

### 6. I varje kunds Teams-kanal (två minuter per kanal)

**Webhook för automatisk postning**

1. I kanalen: **… → Arbetsflöden** (Workflows).
2. Välj mallen **”Skicka till en kanal när en webhook-begäran tas emot”** (*Post to a channel when a webhook request is received*).
3. Kontrollera team och kanal och skapa flödet. Kopiera adressen som visas.
4. Klistra in den under kunden i Klientdesk → Inställningar → **Workflows-webhook**.

Adressen fungerar som en nyckel: den som har den kan posta i kanalen. Dela den inte.

**Åtgärdslistan som flik**

1. I Klientdesk → Inställningar, klicka **Kopiera adressen** vid kundens åtgärdslista.
2. I kanalen: **+ → Lists → Lägg till en befintlig lista**, och klistra in adressen.
3. Kontrollera att kanalens medlemmar har behörighet till kundwebbplatsen. Annars ser de inte listan.

### 7. Testa

**Actions → Måndagsuppdatering → Run workflow**:
- med **dry_run** ikryssat läser jobbet allt men skapar och postar ingenting. Loggen visar antal kunder, möten och vad som skulle hända.
- utan kryss körs allt direkt, en gång per vecka. Kryssa i **force** för att köra igen samma vecka.

### 8. Fortnox-tid

Kräver att Lennox Fortnox har licens för tidredovisning och en integrationslicens (ingår i de flesta paket).

1. **Registrera appen i Fortnox.** Logga in på [Fortnox utvecklarportal](https://apps.fortnox.se/developer) med ett Fortnox-konto. Det kan vara ett eget utvecklarkonto, det behöver inte vara Lennox. Skapa en app som heter `Klientdesk`:
   - Behörigheter: **Tidredovisning** (`timereporting`) och **Företagsinformation** (`companyinformation`).
   - Omdirigerings-URI: `https://gabekarp.github.io/lennox-client-desk/fortnox.html`
   - Slå på **servicekonto**, alltså att bara en administratör kan aktivera.
   - Kopiera **Client-ID** och **Client-Secret**.
2. Lägg in Client-ID som `fortnoxClientId` i `config.js`. Det är inte hemligt.
3. Lägg in två GitHub-hemligheter: `FORTNOX_CLIENT_ID` och `FORTNOX_CLIENT_SECRET`.
4. **Anslut.** En systemadministratör i Lennox Fortnox öppnar Klientdesk och klickar på **Inställningar → Fortnox → Anslut Fortnox**, och godkänner sedan. Fortnox skickar personen till en sida med en engångskod. Inom 10 minuter: **Actions → Fortnox-tid → Run workflow**, klistra in koden och kör.
   Därefter loggar jobbet in med Fortnox servicekonto (Client Credentials). Det finns inga lösenord eller refresh-tokens som behöver förnyas.
5. **Per kund** under Inställningar → Kunder anger du:
   - **Fortnox-kundnummer** (flera går att ange med komma). Kunder som heter samma sak i Fortnox kopplas automatiskt.
   - **Timmar per månad**.

Det som räknas är arbetad tid i Fortnox på kundens kundnummer. Frånvaro räknas inte. ”Före plan” betyder att mer tid har gått åt än vad månadens passerade vardagar motsvarar.

Tiden står också i veckouppdateringen i kundens Teams-kanal, så alla i kanalen ser den.

### 9. Publicitet från Retriever

Retriever har inget öppet API för bevakningen, men levererar ett **RSS-flöde per sökprofil**. Det är det Klientdesk läser.

1. **Be er kontakt på Retriever** om en RSS-adress (”RSS-flöde från Monitor”) för varje sökprofil ni har per kund.
2. **Klistra in adresserna** i Klientdesk under **Inställningar → Kunder → Retriever-flöden**. Ange gärna en **kampanj/aktivitet** per flöde, till exempel en sökprofil per kampanj. Den sätts på artiklarna och kan ändras per artikel.
3. **Fyll i räckvidd** under **Inställningar → Publicitet → Räckvidd per medium**. Det räcker en gång per medium, så används siffran för alla artiklar därifrån.
4. **Notiser** går till kundens Teams-kanal via samma webhook som veckouppdateringen. De kan stängas av per kund.

Så fungerar det:

| Fält | Varifrån |
|---|---|
| Medium, rubrik, datum, länk, webb/print (och skribent, ingress) | Automatiskt från Retriever-flödet |
| Räckvidd | Från tabellen Räckvidd per medium, eller anges per artikel |
| Annonsvärde | Anges per artikel (finns i Retriever Monitor) |
| PDF | Laddas upp per artikel och sparas i kundens mapp under `Publicitet/år`. Spara bara PDF:er enligt ert avtal med Retriever. |
| Kampanj/aktivitet | Från flödet, och kan ändras per artikel |

- Första gången ett flöde läses importeras de artiklar som redan finns, **utan** notis. Därefter aviseras varje ny artikel.
- En artikel som finns i flera sökprofiler sparas en gång.
- Retrievers dokumenterade flöde innehåller inte räckvidd, annonsvärde eller PDF. Fråga gärna Retriever om de kan lägga till räckvidd och annonsvärde i flödet eller har ett API för ert konto. Jobbet läser redan in räckvidd och annonsvärde om de finns i flödet.
- Artiklar som inte kommer från Retriever lägger du till med **Lägg till artikel**.

## Månadsrapporter

Under **Månadsrapporter** i menyn ser du alla kunder för en månad, och varje kund har fliken **Månadsrapport**. Förra månaden visas först.

1. **Skapa rapport** (eller **Skapa alla** för månaden). Rapporten fylls i med:
   - **Sammanfattning**: en mening om månaden. Skriv gärna till några rader själv.
   - **Tid**: rapporterade timmar från Fortnox, per person, och hur det står mot månadens timmar.
   - **Genomförda åtgärder**: åtgärder som markerades som klara under månaden.
   - **Möten**: kundens möten i kalendern under månaden.
   - **Publicitet**: antal artiklar, räckvidd och annonsvärde, per kampanj och per artikel.
   - **Nästa steg**: öppna åtgärder och möten som är inplanerade de närmaste 30 dagarna.
2. **Redigera** genom att klicka i texten. Rubriker, tabeller och listor går att ändra, och verktygsraden har fet, kursiv, mellanrubrik och listor. Avsnitt kan döljas, och du kan lägga till egna avsnitt. Allt sparas automatiskt i SharePoint, så kollegor ser samma rapport.
3. **Uppdatera siffror** hämtar om allt till de avsnitt du inte har ändrat. **Hämta om** på ett avsnitt bygger om just det avsnittet.
4. **Word** laddar ner en .docx och **PDF** öppnar utskrift där du väljer *Spara som PDF*.
5. **Markera som klar** låser rapporten och sparar den som Word i kundens mapp (`Rapporter/ÅÅÅÅ-MM Månadsrapport - Kund.docx`). **Ändra igen** låser upp den.

Bra att veta:
- Om två personer ändrar samma rapport samtidigt säger Klientdesk till, och du väljer om du vill se den andras version eller spara din.
- Tiden för äldre månader finns från och med att Fortnox-jobbet har körts en gång efter den här uppdateringen. Det hämtar då de senaste 12 månaderna.
- Mappen för Word-filerna ändrar du under Inställningar → Dagordningar, uppdateringar och rapporter.

## Varje vecka

- **Måndag 08:00** skapas dagordningarna och uppdateringarna postas. GitHub startar schemalagda jobb ibland några minuter sent. Jobbet körs en gång i timmen på måndagsmorgonen, väntar in rätt klockslag och gör jobbet bara en gång. Det blir därför rätt både på sommar- och vintertid.
- Om en körning misslyckas mejlar GitHub dig, och Klientdesk visar det under Måndagsuppdatering.
- Under **Måndagsuppdatering** i appen ser du hur varje inlägg kommer att se ut, och efteråt när det postades. Ändra åtgärderna om något ska se annorlunda ut, eftersom inlägget byggs från dem.

## I Teams

- **Status**: ändra direkt i fliken *Åtgärder – Kund*. Klientdesk läser samma lista, så ändringen syns direkt (tryck på ↻ eller ladda om).
- **Kommentarer**: svara på veckouppdateringen i kanalen. Svaren visas under **Från Teams** på kundsidan och räknas på översikten. Med **Gör till åtgärd** blir en kommentar en åtgärd.
- Knapparna i inlägget leder till åtgärdslistan, kundsidan i Klientdesk och kundmappen.

## Snabbkommandon

- **Ny åtgärd**: skriv på raden ”Lägg till en åtgärd…” och tryck Enter. `@namn` sätter ansvarig. Ett datumord sist sätter datum: `idag`, `imorgon`, en veckodag (`fre`), `nästa vecka`, `21/1` eller `2027-01-21`. Exempel: `Skicka medielista till Maria @Elin fre`.
- Klicka på ringen för att byta status (Att göra → Pågår → Klar). Klicka på raden för att öppna åtgärden.
- **⌘K / Ctrl+K** hoppar vart som helst. **C** skapar en åtgärd.

## Bra att veta

- Kanalerna måste ligga i samma Microsoft 365-organisation som du loggar in i.
- Inställda, avböjda och heldagshändelser tas inte med. Det gör inte heller möten utan andra deltagare.
- Befintliga dagordningar skrivs aldrig över.
- Klienthemligheten slutar gälla efter högst 24 månader. Skapa en ny och byt `AZURE_CLIENT_SECRET` innan dess.
- Jobbets logg innehåller bara antal, aldrig kundnamn eller mötesrubriker.

## Felsökning

| Problem | Lösning |
|---|---|
| *AADSTS50011 … redirect URI* vid inloggning | Adressen i webbläsaren måste vara exakt `https://gabekarp.github.io/lennox-client-desk/`, med snedstreck sist. |
| *Kräver administratörsgodkännande* | En administratör behöver bevilja medgivande i appregistreringen. |
| Inga kunder | Kontrollera `siteUrl`, `library` och `clientsFolder` i `config.js`. |
| ”Kunde inte läsa kanalen” | Du måste vara medlem i kanalen, och `ChannelMessage.Read.All` måste vara godkänd. |
| Jobbet: *Inloggningen mot Microsoft misslyckades* | Kontrollera de tre GitHub-hemligheterna och att hemligheten inte har gått ut. |
| Jobbet: *Access denied* mot SharePoint | Steg 3.4, behörigheten `write` på kundwebbplatsen, saknas. |
| Fortnox-tid: *Fortnox godtog inte koden* | Koden gäller i 10 minuter och bara en gång. Anslut igen från Inställningar → Fortnox. |
| Fortnox-tid: *Inloggningen mot Fortnox misslyckades* | Kontrollera `FORTNOX_CLIENT_ID` och `FORTNOX_CLIENT_SECRET`, och att anslutningen inte har tagits bort i Fortnox. |
| En kund visar ”Inte kopplad” under tid | Ange kundens Fortnox-kundnummer under Inställningar → Kunder. Inställningar → Fortnox listar tid på okopplade kunder. |
| Publicitet: *ett flöde kunde inte läsas (flödet svarade 401/403)* | Adressen kräver inloggning eller har slutat gälla. Be Retriever om en ny RSS-adress. Status per flöde syns under Inställningar → Kunder. |
| Månadsrapport: tiden saknas för en äldre månad | Kör ”Fortnox-tid” en gång i GitHub Actions (Actions → Fortnox-tid → Run workflow), och klicka sedan på *Hämta om* på avsnittet Tid. |
| Månadsrapport: *Någon annan har ändrat rapporten samtidigt* | Välj *Visa deras version* för att se kollegans ändringar, eller *Spara min version* för att skriva över. |
| Jobbet: *webhooken svarade 4xx* | Flödet i kanalen är avstängt eller borttaget. Skapa ett nytt och klistra in den nya adressen. |

## Filer

| Fil | Innehåll |
|---|---|
| `index.html` | Webbappen |
| `core.js` | Delad logik: datum, mötesmatchning, dagordningen, veckouppdateringen, medietrackern och månadsrapporten |
| `config.js` | Inställningar för installationen |
| `vendor/` | Microsofts inloggningsbibliotek (MSAL 4.30.0) och docx 9.5.1 för Word |
| `fortnox.html` | Sidan Fortnox skickar tillbaka till när anslutningen godkänts |
| `automation/monday.mjs` | Måndagsjobbet |
| `automation/fortnox.mjs` | Hämtar tid från Fortnox |
| `automation/media.mjs` | Hämtar publicitet från Retriever och skickar notiser |
| `automation/lib.mjs` | Delad kod för jobben |
| `.github/workflows/monday.yml` | Schemat för måndagsjobbet |
| `.github/workflows/fortnox.yml` | Schemat för Fortnox-tid |
| `.github/workflows/media.yml` | Schemat för publicitet från Retriever |
| `.github/workflows/pages.yml` | Publicering till GitHub Pages |
