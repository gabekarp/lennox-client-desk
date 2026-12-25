# Klientdesk

Projektdesk för Lennox PR:s kundarbete, byggd på Microsoft 365.

- **Inloggning med Microsoft**: alla loggar in med sitt Lennox-konto. Varje kund är ett projekt med en projektledare och medlemmar, och var och en ser bara sina projekt. Administratörer ser allt och hanterar användarna.

- **Alla kunder**: veckans möten, öppna och försenade uppgifter, nästa möte, kommentarer från Teams och om veckouppdateringen är postad.
- **En sida per kund**: kommande möten, uppgifter, kundens SharePoint-mappar och senast ändrade filer, filsök, kommentarer från Teams och veckouppdateringen.
- **Varje måndag kl. 08:00, automatiskt**: en Word-dagordning per kundmöte sparas i kundens mapp, och en veckouppdatering postas i varje kunds Teams-kanal med veckans möten, länkar till dagordningarna och alla öppna uppgifter, sorterade per aktivitet.
- **Tid från Fortnox**: tid kvar av månadens timmar per kund och hur mycket var och en har lagt. Siffrorna hämtas från Fortnox varje timme på vardagar och står också i måndagens veckouppdatering.
- **Publicitet**: en medietracker per kund och en sammanställning för alla kunder, med medium, journalist, rubrik, datum, länk, webb/print, räckvidd, annonsvärde, PDF och kampanj. Går att sortera och filtrera på tid, kampanj och typ, och sortera på journalist. Nya artiklar hämtas från Retriever varje timme och aviseras i kundens Teams-kanal.
- **Månadsrapport**: en rapport per kund och månad med tid per person från Fortnox, uppgifter som blev klara, möten och publicitet. Den går att redigera direkt i Klientdesk och laddas ner som Word eller PDF. När den markeras som klar sparas den som Word i kundens mapp.
- **Aktiviteter**: en uppgift kan märkas med den aktivitet den hör till, t.ex. Almedalen. Då kan du se allt som ska göras för en aktivitet, och måndagens uppdatering sorterar uppgifterna per aktivitet.
- **Kalender per kund**: möten, uppgifter med datum, planerade aktiviteter ur årsplaner och workshops, kundens egna händelser och externa händelser att känna till eller nyhetshaka på, färgkodade per typ. Claude fyller på varje vecka, och du kan hämta in mer från kundens Claude-projekt.
- **I Teams**: varje kanal har kundens uppgiftslista som flik, där vem som helst kan ändra status. Svar på veckouppdateringen syns i Klientdesk och kan göras om till uppgifter med ett klick.

Adress: **https://lennox-pr.github.io/lennox-client-desk/**

## Så hänger det ihop

| Del | Var | Vad |
|---|---|---|
| Webbappen | GitHub Pages (`index.html`, `core.js`, `config.js`) | Du loggar in med ditt Microsoft-konto. Appen läser och skriver direkt i Microsoft 365 och sparar inget någon annanstans. |
| Kundmappar och dagordningar | SharePoint, en mapp per kund | Dagordningarna hamnar i en undermapp, standard `Dagordningar`. |
| Uppgifter | En SharePoint-lista per kund, ”Uppgifter – Kundnamn” | Skapas automatiskt. Läggs som flik i kundens Teams-kanal. Listor som skapades tidigare heter ”Åtgärder – Kundnamn” och fungerar som förut, se Bra att veta. |
| Inställningar | `Kundmappen/_klientdesk/config.json` | Användare och roller, projektgrupper, domäner, kanaler och webhooks. Ändras i appen under Inställningar. |
| Måndagsjobbet | GitHub Actions (`.github/workflows/monday.yml`, `automation/monday.mjs`) | Läser kalendrarna för alla i kundernas projektgrupper, skapar dagordningar, postar uppdateringarna och skriver resultatet i `_klientdesk/state.json`. |
| Tid | Fortnox → GitHub Actions (`.github/workflows/fortnox.yml`, `automation/fortnox.mjs`) → `_klientdesk/tid.json` | Varje timme på vardagar summeras rapporterad tid per kund och person för förra och den här månaden. De senaste 13 månaderna sparas, så att månadsrapporterna har tiden. |
| Kalender | SharePoint-listan ”Kalender – Kundnamn” + GitHub Actions (`.github/workflows/kalender.yml`, `automation/kalender.mjs`) | Möten och uppgifter visas direkt. Varje morgon läses kundernas kalenderflöden, och varje måndag läser Claude planeringsfiler och letar externa händelser. |
| Månadsrapporter | `_klientdesk/rapporter`, en fil per kund och månad | Redigeras i appen. När en rapport markeras som klar sparas en Word-fil i kundens mapp, standard `Rapporter`. |
| Publicitet | Retriever-flöden → GitHub Actions (`.github/workflows/media.yml`, `automation/media.mjs`) → SharePoint-listan ”Publicitet – Kundnamn” | Varje timme 06–22 läses kundernas flöden. Nya artiklar sparas och aviseras i kundens kanal. |
| Postning i Teams | En Workflows-webhook per kanal | Microsoft tillåter inte att ett automatiskt jobb postar vanliga kanalmeddelanden direkt, så inlägget går via kanalens arbetsflöde och visas som ”Gabe Karp via Workflows”. |

## Installation

Räkna med ungefär en timme första gången. Steg 2 och 3 kräver en administratör i Lennox Microsoft 365 (eller att IT gör dem).

### 1. GitHub Pages

1. Repot ligger i organisationen **Lennox-PR** och är privat. Då kräver GitHub Pages att organisationen har planen **GitHub Team**. Kräv tvåstegsverifiering för alla i organisationen (*Settings → Authentication security*), eftersom den som kan ändra repot också styr jobben.
2. I repot: **Settings → Pages → Build and deployment → Source: GitHub Actions**.
3. Under **Actions** kör du **Publicera Klientdesk** (eller gör en ändring i `config.js`). Efter en minut finns appen på adressen ovan. Tills steg 4 är klart visar den Kom igång-sidan.

Själva sidan går att nå för alla som har adressen, men den innehåller ingen kunddata. Allt hämtas först efter inloggning med ett Lennox-konto.

### 2. Appregistrering för webbappen: ”Klientdesk”

I **entra.microsoft.com → Appregistreringar → Ny registrering**:

1. Namn: `Klientdesk`. Kontotyper: **endast den här organisationskatalogen**.
2. Omdirigerings-URI: **Ensidesprogram (SPA)**, `https://lennox-pr.github.io/lennox-client-desk/`
3. **API-behörigheter → Lägg till → Microsoft Graph → Delegerade behörigheter**:

   | Behörighet | Varför |
   |---|---|
   | `User.Read` | Ditt namn och din e-post |
   | `Calendars.Read` | Veckans möten |
   | `Files.ReadWrite.All` | Kundmappar, dagordningar, inställningsfilen |
   | `Sites.Manage.All` | Skapa och uppdatera kundernas uppgiftslistor |
   | `Team.ReadBasic.All`, `Channel.ReadBasic.All` | Välja kanal per kund |
   | `ChannelMessage.Read.All` | Läsa svaren på veckouppdateringen |
   | `ChannelMessage.Send` | ”Posta nu” från appen |

4. Klicka **Bevilja administratörsmedgivande**.
5. Notera **Program-ID (klient)** och **Katalog-ID (klientorganisation)**. De fylls i på Kom igång-sidan i steg 4.

Lägg gärna till `https://lennox-pr.github.io/lennox-client-desk/index.html` som en andra omdirigerings-URI, ifall någon öppnar sidan med den adressen.

Appen agerar bara som den som är inloggad och kommer inte åt något den personen inte redan kan öppna.

### 3. Appregistrering för måndagsjobbet: ”Klientdesk – måndagsjobb”

Jobbet körs utan att någon är inloggad, så det behöver en egen registrering. Den har ingen hemlighet: Microsoft litar i stället på GitHub, och bara jobb som körs från grenen `main` i repot `Lennox-PR/lennox-client-desk` kan logga in som appen.

1. **Ny registrering**: `Klientdesk – måndagsjobb`, endast den här organisationskatalogen, ingen omdirigerings-URI.
2. **Certifikat och hemligheter → Federerade autentiseringsuppgifter → Lägg till autentiseringsuppgift** (*Federated credentials → Add credential*). Scenario: **GitHub Actions som distribuerar Azure-resurser** (*GitHub Actions deploying Azure resources*). Organisation `Lennox-PR` (id `373553780`), lagringsplats `lennox-client-desk` (id `1501713560`), entitetstyp **Gren** (*Branch*), gren `main`, namn `github-main`. Identifieraren blir `repo:Lennox-PR@373553780/lennox-client-desk@1501713560:ref:refs/heads/main`. GitHub tar med id-numren så att uppgiften alltid är knuten till just det här repot. Id-numren finns i repots API-svar (`id` och `owner.id`) och ändras inte om repot byter namn. Skapa **ingen** klienthemlighet.
3. **API-behörigheter → Microsoft Graph → Programbehörigheter**: lägg bara till `Sites.Selected`. Den ger ingen åtkomst förrän den beviljas för en enskild webbplats (nästa punkt). Klicka **Bevilja administratörsmedgivande**.

   Lägg **inte** till `Calendars.Read` här. Den skulle gälla alla brevlådor i organisationen. Kalenderåtkomsten ges i punkt 5, begränsad till en grupp.
4. **Ge jobbet skrivbehörighet till kundwebbplatsen, och bara den.** En administratör gör det i [Graph Explorer](https://developer.microsoft.com/graph/graph-explorer):
   - `GET https://graph.microsoft.com/v1.0/sites/lennox.sharepoint.com:/sites/Kunder`. Kopiera `id`.
   - `POST https://graph.microsoft.com/v1.0/sites/{id}/permissions` med:
     ```json
     { "roles": ["write"],
       "grantedToIdentities": [{ "application": { "id": "<måndagsjobbets program-ID>", "displayName": "Klientdesk – måndagsjobb" } }] }
     ```
   Den som gör det behöver vara SharePoint-administratör (eller mer) och medlem på webbplatsen, och godkänner `Sites.FullControl.All` för sig själv i Graph Explorer.
5. **Ge jobbet läsrätt till kalendrarna för alla som använder Klientdesk.** Måndagsjobbet läser kalendrarna för alla i varje kunds projektgrupp. IT skapar en e-postaktiverad säkerhetsgrupp, t.ex. *Klientdesk-användare*, med alla som använder Klientdesk, och begränsar jobbets kalenderåtkomst till gruppens medlemmar med *RBAC for Applications* i Exchange Online PowerShell (`Connect-ExchangeOnline`). Objekt-ID:t finns under *Enterprise applications*, inte under Appregistreringar:
   ```powershell
   New-ServicePrincipal -AppId <jobbappens program-ID> -ObjectId <objekt-ID under Enterprise applications> -DisplayName "Klientdesk – måndagsjobb"
   $dn = (Get-DistributionGroup -Identity "<gruppens e-postadress>").DistinguishedName
   New-ManagementScope -Name "Klientdesk calendars" -RecipientRestrictionFilter "MemberOfGroup -eq '$dn'"
   New-ManagementRoleAssignment -App <jobbappens program-ID> -Role "Application Calendars.Read" -CustomResourceScope "Klientdesk calendars"
   Test-ServicePrincipalAuthorization -Identity <jobbappens program-ID> -Resource <en medlems e-post> | Format-Table
   ```
   Nya kollegor läggs till i gruppen. Samma grupp kan användas för att begränsa vem som får logga in (*Assignment required* på appen Klientdesk).

Lägg sedan in två värden i GitHub under **Settings → Secrets and variables → Actions → New repository secret**:

| Namn | Värde |
|---|---|
| `AZURE_TENANT_ID` | Katalog-ID |
| `AZURE_CLIENT_ID` | Måndagsjobbets program-ID |

Ingen klienthemlighet behövs. Finns `AZURE_CLIENT_SECRET` kvar från en tidigare installation används den i stället för den federerade inloggningen. Byt så här: lägg till den federerade uppgiften (punkt 2), ta bort `AZURE_CLIENT_SECRET` i GitHub, kör ett jobb för hand och kontrollera att det blir grönt, och ta sedan bort hemligheten i Entra.

### 4. Kom igång-sidan (fyller i `config.js` åt dig)

Öppna appens adress. Så länge `config.js` saknar uppgifterna visar den **Kom igång**:

1. Fyll i **Program-ID** och **Katalog-ID** från steg 2, och adressen till mappen med en mapp per kund. Öppna mappen i SharePoint i webbläsaren och kopiera adressen; vanliga mappadresser och delningslänkar fungerar.
2. Klicka **Logga in och testa**. Sidan loggar in med uppgifterna och kontrollerar inloggningen, kundmappen, kalendern, Teams och SharePoint-listorna, med förklaringar om något saknas.
3. Kopiera den färdiga `config.js`, klicka **Öppna config.js i GitHub**, klicka på pennan, markera allt, klistra in och klicka **Commit changes**. Du blir administratör i filen.

Appen publiceras om automatiskt. Ladda om efter en minut och logga in. Uppgifterna ligger bara i webbläsarfliken tills dess. Den som vill kan fylla i `config.js` för hand i stället:

```js
clientId:      '…',                                         // från steg 2
tenantId:      '…',
admins:        ['gabe@lennoxpr.se'],                         // valfritt, se Inloggning, användare och projekt
siteUrl:       'https://lennox.sharepoint.com/sites/Kunder', // webbplatsen med kundmapparna
library:       '',                                          // tomt = standardbiblioteket
clientsFolder: 'Kunder',                                    // mappen med en mapp per kund
```

När måndagsjobbet postar, en eventuell extra kalender och Fortnox Client-ID ställs in i appen under **Inställningar**. Värden för `calendarUser`, `mondayTime` och `fortnoxClientId` i en äldre `config.js` gäller tills de ändras där.

### 5. Första inloggningen

Öppna appen och logga in. Klientdesk skapar en uppgiftslista per kund och sparar inställningarna i SharePoint. Under **Inställningar**:

1. **Användare**: du är administratör om `config.js` kom från Kom igång-sidan. Lägg till kollegorna. Se *Inloggning, användare och projekt* nedan.
2. **Måndagsjobbet**: välj tid, 07:00–10:00. Jobbet läser kalendrarna för alla i varje kunds projektgrupp. Vill du att någon annans kalender läses för alla kunder, t.ex. den som bokar kundmöten, anger du den som extra kalender.
3. **Kunder**: för varje kund väljer du **projektledare** och **medlemmar** och anger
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

**Uppgiftslistan som flik**

1. I Klientdesk → Inställningar, klicka **Kopiera adressen** vid kundens uppgiftslista.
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
   - Omdirigerings-URI: `https://lennox-pr.github.io/lennox-client-desk/fortnox.html`
   - Slå på **servicekonto**, alltså att bara en administratör kan aktivera.
   - Kopiera **Client-ID** och **Client-Secret**.
2. Lägg in Client-ID i Klientdesk under **Inställningar → Fortnox**. Det är inte hemligt.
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
3. **Fyll i räckvidd** under **Inställningar → Publicitet → Räckvidd per medium**. Räckvidden anges per medium och typ, eftersom till exempel Aftonbladet webb och Aftonbladet print har olika räckvidd. Det räcker en gång per rad, så används siffran för alla artiklar av den typen från mediet. En räckvidd som sparades innan typen fanns med gäller hela mediet och visas grå. Skriver du in en egen siffra för en typ ändras de artiklar av den typen som hade fått den gemensamma siffran, men inte artiklar där någon skrivit in en annan siffra för hand.
4. **Notiser** går till kundens Teams-kanal via samma webhook som veckouppdateringen. De kan stängas av per kund.

Så fungerar det:

| Fält | Varifrån |
|---|---|
| Medium, rubrik, datum, länk, webb/print (och ingress) | Automatiskt från Retriever-flödet |
| Journalist | Från flödet när det har skribentens namn, annars anges den per artikel. Fältet föreslår journalister som redan finns, de som skrivit i samma medium först. E-postadresser och fotografer tas bort, och flera namn skrivs med komma. |
| Räckvidd | Från tabellen Räckvidd per medium (per medium och typ), eller anges per artikel. Byter du typ på en artikel byts räckvidden till den typens. |
| Annonsvärde | Anges per artikel (finns i Retriever Monitor) |
| PDF | Laddas upp per artikel och sparas i kundens mapp under `Publicitet/år`. Spara bara PDF:er enligt ert avtal med Retriever. |
| Kampanj/aktivitet | Från flödet, och kan ändras per artikel |

- Första gången ett flöde läses importeras de artiklar som redan finns, **utan** notis. Därefter aviseras varje ny artikel.
- En artikel som finns i flera sökprofiler sparas en gång.
- Retrievers dokumenterade flöde innehåller inte räckvidd, annonsvärde eller PDF. Fråga gärna Retriever om de kan lägga till räckvidd och annonsvärde i flödet eller har ett API för ert konto. Jobbet läser redan in räckvidd och annonsvärde om de finns i flödet.
- Artiklar som inte kommer från Retriever lägger du till med **Lägg till artikel**.

## Inloggning, användare och projekt

**Inloggning.** Sidan visar ingenting förrän man loggat in med ett Microsoft-konto i Lennox organisation. Den publicerade sidan har inga exempeldata; de finns bara i förhandsvisningen i Claude. Själva sidans kod går att ladda ner för den som har adressen, men den innehåller inga kunduppgifter eller hemligheter. Allt innehåll hämtas från Microsoft 365 efter inloggningen.

**Användare.** Under **Inställningar → Användare** lägger en administratör till alla som ska kunna använda Klientdesk, med samma e-post som de loggar in med. Den som loggar in utan att finnas i listan får beskedet att be en administratör om tillgång. Varje användare har en roll:

| Roll | Ser | Kan ändra |
|---|---|---|
| **Administratör** | Alla kunder | Användare och roller, alla inställningar och alla projektgrupper |
| **Användare** | Kunder där de är projektledare eller medlemmar | Uppgifter, möten, publicitet, rapporter och kalender i sina projekt. Som **projektledare** även vilka medlemmar projektet har |

E-postadresser i `admins` i `config.js` är alltid administratörer och kan inte tas bort i appen. Det är valfritt. Innan någon administratör är vald ser alla som loggar in allt, och en rad överst påminner om att välja en. Det går inte att ta bort eller nedgradera den sista administratören.

**Projekt.** Varje kund är ett projekt med en **projektledare** och **medlemmar**. Ändra gruppen under **Projektgrupp** uppe till höger på kundsidan eller under **Inställningar → Kunder**. Administratörer väljer projektledare; projektledaren och administratörer lägger till och tar bort medlemmar. Byter en administratör projektledare blir den förra kvar som medlem.

- Ansvariga för en uppgift väljs bland projektgruppen. Skriver du `@namn` på någon utanför gruppen varnar Klientdesk att hen inte ser uppgiften.
- En kund utan projektgrupp syns bara för administratörer.
- Måndagsinlägget, notiserna och kalenderjobbet går som förut till kundens Teams-kanal, oavsett projektgrupp.

**Vad det skyddar.** Projektgrupperna styr vad Klientdesk visar och hämtar. Själva SharePoint-listorna och kundmapparna styrs av SharePoint: den som har åtkomst till webbplatsen kan fortfarande öppna dem direkt i SharePoint eller Teams. Ska en kund vara helt stängd för andra behöver dess filer och listor egna behörigheter i SharePoint.

**Valfritt: stäng inloggningen i Entra.** Vill du att bara utvalda personer ens ska kunna logga in: Microsoft Entra → *Enterprise applications* → **Klientdesk** → *Properties* → **Assignment required?** = *Yes*, och lägg sedan till personerna eller en grupp under *Users and groups*. Andra i organisationen stoppas då redan vid inloggningen.

**Samtidiga ändringar.** Klientdesk läser om inställningarna precis innan den sparar och lägger bara på det du själv ändrat, så att en projektledare och en administratör inte skriver över varandra.

## Månadsrapporter

Under **Månadsrapporter** i menyn ser du alla kunder för en månad, och varje kund har fliken **Månadsrapport**. Förra månaden visas först.

1. **Skapa rapport** (eller **Skapa alla** för månaden). Rapporten fylls i med:
   - **Sammanfattning**: en mening om månaden. Skriv gärna till några rader själv.
   - **Tid**: rapporterade timmar från Fortnox, per person, och hur det står mot månadens timmar.
   - **Genomförda uppgifter**: uppgifter som markerades som klara under månaden.
   - **Möten**: kundens möten i kalendern under månaden.
   - **Publicitet**: antal artiklar, räckvidd och annonsvärde, per kampanj och per artikel med medium och journalist.
   - **Nästa steg**: öppna uppgifter och möten som är inplanerade de närmaste 30 dagarna.
2. **Redigera** genom att klicka i texten. Rubriker, tabeller och listor går att ändra, och verktygsraden har fet, kursiv, mellanrubrik och listor. Avsnitt kan döljas, och du kan lägga till egna avsnitt. Allt sparas automatiskt i SharePoint, så kollegor ser samma rapport.
3. **Uppdatera siffror** hämtar om allt till de avsnitt du inte har ändrat. **Hämta om** på ett avsnitt bygger om just det avsnittet.
4. **Word** laddar ner en .docx och **PDF** öppnar utskrift där du väljer *Spara som PDF*.
5. **Markera som klar** låser rapporten och sparar den som Word i kundens mapp (`Rapporter/ÅÅÅÅ-MM Månadsrapport - Kund.docx`). **Ändra igen** låser upp den.

Bra att veta:
- Om två personer ändrar samma rapport samtidigt säger Klientdesk till, och du väljer om du vill se den andras version eller spara din.
- Tiden för äldre månader finns från och med att Fortnox-jobbet har körts en gång efter den här uppdateringen. Det hämtar då de senaste 12 månaderna.
- Mappen för Word-filerna ändrar du under Inställningar → Dagordningar, uppdateringar och rapporter.

## Kalender

Varje kund har fliken **Kalender** med en månadsvy och en lista. Färgerna visar vad det är:

| Typ | Färg | Varifrån |
|---|---|---|
| Möte | Blå | Din kalender i Microsoft 365, automatiskt |
| Uppgift | Grå | Uppgifter med datum, automatiskt |
| Aktivitet | Lila | Pressutskick, utspel, event – ur årsplaner och workshops eller tillagt för hand |
| Kampanj | Rosa | Kampanjperioder |
| Planering | Grön | Workshops, årsplanering, strategimöten |
| Kundens händelse | Olivgrön | Kundens egna rapportsläpp, stämmor, lanseringar |
| Extern | Orange | Rapporter, beslut, temadagar och event att känna till eller nyhetshaka på |

Klicka på typerna överst för att visa eller dölja dem. En händelse kan kopplas till en uppgift, och **Skapa uppgift** gör en uppgift av den (”Nyhetshaka: …” tre dagar före). Det som Claude eller ett flöde har lagt in märks med **Ny** tills någon har öppnat det. Tar du bort en sådan händelse kommer den inte tillbaka.

Händelserna kommer in på fyra sätt:

**1. Från kundens Claude-projekt (när du vill).** Klicka på **Från Claude-projekt** i kalendern och **Kopiera prompten**. Klistra in den i en ny chatt i kundens projekt i Claude. Claude använder allt underlag i projektet och söker på webben. Klistra in svaret i Klientdesk, bocka för det du vill ha och klicka **Lägg till markerade**. Det som redan finns i kalendern är redan avbockat. Claude-projekt går inte att koppla direkt till andra verktyg, därför går det via kopiera och klistra in.

**2. Claude varje måndag (automatiskt).** Ett GitHub-jobb startar Claude för varje kund. Claude
- läser nya eller ändrade filer i kundens planeringsmapp (standard `Planering`, med undermappar) – Word, PowerPoint, Excel, PDF och textfiler – och lägger in de planerade aktiviteterna, och
- letar externa händelser på webben utifrån **underlaget om kunden** (Inställningar → Kunder). Claude tittar bland annat i SCB:s publiceringskalender, riksdagens och regeringens kalendrar, hos myndigheter och branschorganisationer och i listor över temadagar.

  Så här kommer du igång:
  1. **Underlaget.** Under Inställningar → Kunder, klicka **Kopiera prompt för underlaget**, kör den i kundens Claude-projekt och klistra in svaret i fältet. Ändra gärna. Utan underlag letar Claude inte externa händelser för kunden (planeringsfilerna läses ändå).
  2. **Inloggning för Claude**, en av två GitHub-secrets (Settings → Secrets and variables → Actions):
     - `CLAUDE_CODE_OAUTH_TOKEN` – kör på ditt Claude-abonnemang (Pro, Max, Team eller Enterprise), utan separat API-fakturering. Installera Claude Code på din dator, kör `claude setup-token` och klistra in tokenen. Körningarna räknas mot ditt abonnemangs användning och är kopplade till ditt konto.
     - `ANTHROPIC_API_KEY` – en API-nyckel från Claude Console. Betalas per användning och är inte kopplad till en person. Webbsökning måste vara påslagen för organisationen i Console.
  3. Valfritt: en variabel `CLAUDE_MODEL` (Settings → Secrets and variables → Actions → Variables) om du vill välja modell, t.ex. `claude-sonnet-5-5`.
  4. Testa: Actions → **Kalender** → Run workflow, bocka i **Kör Claude-delen nu** och skriv gärna en kund.

**3. Kalenderflöden (varje morgon, automatiskt).** Under Inställningar → Kunder kan du lägga in kalendrar i iCal- eller RSS-format med nyckelord, t.ex. riksdagens kalender för ett utskott. Händelser de närmaste sex månaderna som innehåller något av nyckelorden läggs in som externa händelser, och flyttas om datumet ändras.
   - **Riksdagen:** gå till data.riksdagen.se/kalender, välj utskott (t.ex. Näringsutskottet) och formatet Icalendar, klicka Visa och kopiera adressen.
   - SCB:s publiceringskalender finns inte som flöde, men Claude tittar i den varje måndag.

**4. För hand.** **Ny händelse**, eller klicka på en dag i månadsvyn.

## Aktiviteter

En uppgift kan höra till en aktivitet, t.ex. *Almedalen*, *Vårkampanjen* eller *Lansering av rapporten*. Det är valfritt: uppgifter utan aktivitet fungerar som förut.

- **Sätta aktivitet**: skriv `#Almedalen` i snabbfältet, t.ex. `Medielista för Almedalen #Almedalen @Johan fre`. Har aktiviteten mellanslag räcker början av namnet om den redan finns (`#vindparken` blir *Vindparken Storberget*), annars skriv `#Ny_aktivitet` med understreck. Aktiviteten går också att sätta eller ändra i fältet **Aktivitet** när du öppnar en uppgift. Där föreslås kundens befintliga aktiviteter, kalenderns aktiviteter och kampanjer och kampanjerna i Publicitet. Stor eller liten bokstav spelar ingen roll, så *almedalen* hamnar under *Almedalen*.
- **Se allt för en aktivitet**: på kundens flik **Uppgifter**, välj aktiviteten i listan bredvid Status/Aktivitet. Du ser då hur många uppgifter som är öppna och klara och kan hoppa till aktiviteten i kalendern. Nya uppgifter du skriver i snabbfältet hamnar i den valda aktiviteten. Välj **Utan aktivitet** för att se det som inte är märkt.
- **Gruppera**: knappen **Aktivitet** grupperar alla uppgifter per aktivitet, med den som har närmast datum först. Klicka på en rubrik för att se bara den aktiviteten.
- **I kalendern**: öppnar du en aktivitet eller kampanj i kalendern visas uppgifterna med samma namn. **Skapa uppgift** från en av kundens egna händelser i kalendern märker uppgiften med händelsens namn.
- **I Teams**: aktiviteten är en kolumn i kundens uppgiftslista och kan ändras direkt i fliken. Syns den inte i fliken, välj **Visa/dölj kolumner** i listan och kryssa i *Aktivitet*.
- **I måndagens uppdatering och månadsrapporten**: se *Varje vecka* nedan. I månadsrapporten får tabellen över klara uppgifter en kolumn för aktivitet.

Kolumnen läggs till automatiskt i befintliga listor första gången någon som får ändra listan, t.ex. en ägare av kundwebbplatsen, öppnar kunden i Klientdesk. Tills dess står kundens uppgifter i måndagens inlägg i en enda lista.

## Varje vecka

- **Måndag 08:00** skapas dagordningarna och uppdateringarna postas. GitHub startar schemalagda jobb ibland några minuter sent. Jobbet körs en gång i timmen på måndagsmorgonen, väntar in rätt klockslag och gör jobbet bara en gång. Det blir därför rätt både på sommar- och vintertid.
- Om en körning misslyckas mejlar GitHub dig, och Klientdesk visar det under Måndagsuppdatering.
- Mötena kommer från kalendrarna för alla i kundens projektgrupp, projektledaren och medlemmarna, plus en eventuell extra kalender. Samma möte i flera kalendrar räknas en gång, och möten markerade som privata används inte. Förhandsvisningen i appen bygger på din egen kalender, så det postade inlägget kan ha fler möten.
- Inlägget innehåller veckans möten, öppna uppgifter sorterade per aktivitet, **På gång externt** (externa händelser i kundens kalender de närmaste två veckorna, med vinkel och källa), tiden i Fortnox och det som blev klart. Har en kund bara externa händelser på gång postas inlägget ändå.
- Uppgifterna i inlägget står under en rubrik per aktivitet, med ansvarig och datum på varje rad. Det som inte hör till någon aktivitet står sist under **Övriga uppgifter**. Har ingen av kundens öppna uppgifter en aktivitet blir det en enda lista. Exempel:

  > **Aktivitet: Almedalen**
  > • Skriv pressmeddelande – Elin Berg, senast fre 26 jun
  > • Medielista för Almedalen – Johan Lind, senast mån 29 jun
  > **Övriga uppgifter**
  > • Fakturaunderlag – Gabe Karp, senast tis 30 jun
- Under **Måndagsuppdatering** i appen ser du hur varje inlägg kommer att se ut, och efteråt när det postades. Ändra uppgifterna eller kalendern om något ska se annorlunda ut, eftersom inlägget byggs från dem.

## I Teams

- **Status och aktivitet**: ändra direkt i kundens uppgiftsflik. Klientdesk läser samma lista, så ändringen syns direkt (tryck på ↻ eller ladda om).
- **Kommentarer**: svara på veckouppdateringen i kanalen. Svaren visas under **Från Teams** på kundsidan och räknas på översikten. Med **Gör till uppgift** blir en kommentar en uppgift.
- Knapparna i inlägget leder till uppgiftslistan, kundsidan i Klientdesk och kundmappen.

## Snabbkommandon

- **Ny uppgift**: skriv på raden ”Lägg till en uppgift…” och tryck Enter. `@namn` sätter ansvarig, flera `@` ger flera ansvariga (`@Elin @Johan`) och `@ingen` ger ingen ansvarig. Utan `@` blir du ansvarig. Ett datumord sist sätter datum: `idag`, `imorgon`, en veckodag (`fre`), `nästa vecka`, `21/1` eller `2027-01-21`. `#aktivitet` sätter aktivitet (se Aktiviteter). Exempel: `Skicka medielista till Maria #Almedalen @Elin fre`.
- **Ansvariga**: en uppgift kan ha en, flera eller ingen ansvarig. Öppna uppgiften och klicka på namnen för att välja. Uppgifter du delar med andra syns under **Mina uppgifter**, och måndagens inlägg skriver t.ex. *Elin Berg och Johan Lind* eller *ingen ansvarig*. I SharePoint-listan och Teams-fliken står flera namn med komma i kolumnen Ansvarig, t.ex. `Elin Berg, Johan Lind`.
- Klicka på ringen för att byta status (Att göra → Pågår → Klar). Klicka på raden för att öppna uppgiften.
- **⌘K / Ctrl+K** hoppar vart som helst. **C** skapar en uppgift.

## Bra att veta

- Kanalerna måste ligga i samma Microsoft 365-organisation som du loggar in i.
- Inställda, avböjda och heldagshändelser tas inte med. Det gör inte heller möten utan andra deltagare.
- Befintliga dagordningar skrivs aldrig över.
- *Åtgärder* heter numera *uppgifter*. Nya listor heter ”Uppgifter – Kundnamn”. Listor som redan fanns heter fortfarande ”Åtgärder – Kundnamn” i SharePoint och fungerar som förut, eftersom Klientdesk hittar listan på dess id och inte på namnet. Vill du byta namn på en sådan lista gör du det i SharePoint (listans inställningar → Listnamn, beskrivning och navigering), och fliken i Teams döper du om med **Byt namn**.
- Sparade månadsrapporter behåller rubriken *Genomförda åtgärder* tills du klickar på **Hämta om** eller **Uppdatera siffror**, eller skriver om rubriken själv.
- Jobben loggar in mot Microsoft utan lagrad hemlighet. Den federerade uppgiften i Entra är knuten till repots namn och grenen `main`, så om repot byter namn eller ägare måste uppgiften ändras.
- Jobbets logg innehåller bara antal, aldrig kundnamn eller mötesrubriker.
- Jobben postar bara till Microsofts adresser för Teams-arbetsflöden (som slutar på `logic.azure.com`, `api.powerplatform.com` eller `webhook.office.com`), även om någon ändrar en webhook i `config.json`.
- Claude läser planeringsfilerna och söker på webben i två separata körningar. Körningen som läser filerna har inga webbverktyg, och webbsökningen ser varken filerna eller kundens interna planer. Claude Code har en fast version i `kalender.yml` (`CLAUDE_CODE_VERSION`); höj den medvetet.
- Inloggningen sparas bara i webbläsarfliken och försvinner när den stängs. En ny flik loggar in igen automatiskt via Microsoft, utan lösenord.
- Den publicerade sidan har en säkerhetspolicy (`automation/csp.mjs`, läggs in vid publiceringen) som bara låter den köra sina egna skript och bara prata med Microsoft. Ändrar du skripten i sidan räknas policyn om automatiskt.

## Felsökning

| Problem | Lösning |
|---|---|
| *AADSTS50011 … redirect URI* vid inloggning | Adressen i webbläsaren måste vara exakt `https://lennox-pr.github.io/lennox-client-desk/`, med snedstreck sist. |
| *Kräver administratörsgodkännande* | En administratör behöver bevilja medgivande i appregistreringen. |
| Inga kunder | Kontrollera `siteUrl`, `library` och `clientsFolder` i `config.js`, eller töm dem och använd Kom igång-sidan igen. |
| Måndagsjobbet: *N gick inte att läsa* | Några i projektgrupperna är inte med i gruppen som jobbet har kalenderåtkomst till. Be IT lägga till dem (steg 3.5). |
| Måndagsjobbet: *kunder utan projektgrupp* | De kunderna får inga möten. Välj projektgrupp under Inställningar → Kunder, eller en extra kalender. |
| ”Kunde inte läsa kanalen” | Du måste vara medlem i kanalen, och `ChannelMessage.Read.All` måste vara godkänd. |
| Jobbet: *Inloggningen mot Microsoft misslyckades … AADSTS700213* (eller *AADSTS70021*) | Den federerade uppgiften i Entra matchar inte. Loggen visar exakt vilken identifierare (subject) GitHub skickar; kopiera den till uppgiften under jobbappens *Federerade autentiseringsuppgifter*. |
| Jobbet: *Inloggningen mot Microsoft misslyckades* (annat fel) | Kontrollera `AZURE_TENANT_ID` och `AZURE_CLIENT_ID`. Används fortfarande en klienthemlighet: kontrollera att den inte har gått ut. |
| Jobbet: *Access denied* mot SharePoint | Steg 3.4, behörigheten `write` på kundwebbplatsen, saknas. |
| Fortnox-tid: *Fortnox godtog inte koden* | Koden gäller i 10 minuter och bara en gång. Anslut igen från Inställningar → Fortnox. |
| Fortnox-tid: *Inloggningen mot Fortnox misslyckades* | Kontrollera `FORTNOX_CLIENT_ID` och `FORTNOX_CLIENT_SECRET`, och att anslutningen inte har tagits bort i Fortnox. |
| En kund visar ”Inte kopplad” under tid | Ange kundens Fortnox-kundnummer under Inställningar → Kunder. Inställningar → Fortnox listar tid på okopplade kunder. |
| Publicitet: *ett flöde kunde inte läsas (flödet svarade 401/403)* | Adressen kräver inloggning eller har slutat gälla. Be Retriever om en ny RSS-adress. Status per flöde syns under Inställningar → Kunder. |
| Månadsrapport: tiden saknas för en äldre månad | Kör ”Fortnox-tid” en gång i GitHub Actions (Actions → Fortnox-tid → Run workflow), och klicka sedan på *Hämta om* på avsnittet Tid. |
| Månadsrapport: *Någon annan har ändrat rapporten samtidigt* | Välj *Visa deras version* för att se kollegans ändringar, eller *Spara min version* för att skriva över. |
| Kalender: *Ingen inloggning för Claude* i jobbets logg | Lägg in `CLAUDE_CODE_OAUTH_TOKEN` eller `ANTHROPIC_API_KEY` som GitHub-secret (se Kalender). |
| Kalender: *Claude-delen misslyckades* | Om tokenen har gått ut: kör `claude setup-token` igen och byt secret. Med API-nyckel: kontrollera saldot och att webbsökning är påslagen i Console. Kör sedan Kalender för hand med **Kör Claude-delen nu**. |
| Kalender: *ett kalenderflöde kunde inte läsas* | Kontrollera adressen. Status per flöde syns under Inställningar → Kunder. |
| Uppgifter: fältet Aktivitet säger *Kolumnen saknas* | Listan saknar kolumnen och du fick inte lägga till den. Be någon med ägarbehörighet på kundwebbplatsen öppna kunden i Klientdesk en gång, eller lägg till en textkolumn med namnet `Activity` i listan. Ladda sedan om. |
| Jobbet: *webhooken svarade 4xx* | Flödet i kanalen är avstängt eller borttaget. Skapa ett nytt och klistra in den nya adressen. |
| Jobbet: *webhooken är inte en adress för Teams-arbetsflöden* | Adressen i Inställningar → Kunder är inte en webhook från Teams. Kopiera den igen från arbetsflödet i kanalen. |

## Filer

| Fil | Innehåll |
|---|---|
| `index.html` | Webbappen |
| `core.js` | Delad logik: datum, mötesmatchning, dagordningen, veckouppdateringen, medietrackern, månadsrapporten och kalendern |
| `config.js` | Inställningar för installationen |
| `vendor/` | Microsofts inloggningsbibliotek (MSAL 4.30.0) och docx 9.5.1 för Word |
| `fortnox.html` | Sidan Fortnox skickar tillbaka till när anslutningen godkänts |
| `automation/monday.mjs` | Måndagsjobbet |
| `automation/fortnox.mjs` | Hämtar tid från Fortnox |
| `automation/csp.mjs` | Lägger in sidans säkerhetspolicy vid publiceringen |
| `automation/media.mjs` | Hämtar publicitet från Retriever och skickar notiser |
| `automation/kalender.mjs` | Läser kalenderflöden och startar Claude för kundkalendrarna |
| `automation/lib.mjs` | Delad kod för jobben |
| `.github/workflows/monday.yml` | Schemat för måndagsjobbet |
| `.github/workflows/fortnox.yml` | Schemat för Fortnox-tid |
| `.github/workflows/media.yml` | Schemat för publicitet från Retriever |
| `.github/workflows/kalender.yml` | Schemat för kundkalendrarna (varje morgon, Claude på måndagar) |
| `.github/workflows/pages.yml` | Publicering till GitHub Pages |
