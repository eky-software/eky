# Työraporttien diagnostiikka, lokitus ja testaus

**Työtapa vahvistettu 16.11.2026. Ei toteutusta.**
Diagnostiikka, lokitus ja testit suunnitellaan ja rakennetaan jokaisen
Android–pilvi–desktop-toteutuspalan rinnalla. Työraportit käyttää EKYn
nykyisiä vastuurajoja. Haun alla erikseen nimetty tapahtumasopimus ja
sen projektiot hyväksyttiin 17.11.2026 päättämisen tarkennuksen kanssa.
Muut moduulikohtaiset tapahtumaehdotukset viimeistellään ennen instrumentointia.
Myös hyväksytty hakuoperaation tilakysely, keskeytys ja tulossäilytys
kuuluvat tähän samaan diagnostiikka- ja lokityöhön.

## Omistavat ohjeet

- [Valmistumisportti](../../ai/workflow.md#toiminnon-valmistumisportti) ja [testauskäytäntö](../../ai/testing-rules.md#checkpoint-pohjainen-testikadenssi).
- [Observability ja audit](../observability-and-audit-plan.md), erityisesti [uuden moduulin portti](../observability-and-audit-plan.md#uuden-moduulin-observability-portti).
- [Tapahtumakatalogi](../r0-observability-event-catalog.md), [retention](../operational-log-retention-plan.md) ja [tukipakettisopimus](../support-bundle-plan.md).
- [Diagnosticsin omistajuus](../../modules/diagnostics.md) ja [0.3.0:n diagnostiikkatyön tausta](../diagnostics-0.2.9-completion-plan.md).
- [Observability-testit](../../ai/testing-rules.md#observability--ja-audit-testit), [E2E-strategia](../e2e-testing-strategy.md), [testiympäristö](../e2e-test-environment.md) ja [kattavuusmatriisi](../r0-e2e-test-matrix.md).

Työraportit ei rakenna omaa yleistä loggeria, virhehallintapakettia,
tukipakettiformaattia tai rinnakkaista diagnostiikkanäkymää.
Uudet raporttitapahtumat kytketään [0.3.2-lähtöpohjan](README.md#ehdotettu-etenemisjärjestys)
diagnostiikan lukusopimukseen.

## Kolme erillistä tietoa

Seuraava taulukko koskee desktopia. Pilvellä on lisäksi oma
[toimiston hakujen lukuaudit](#toimiston-pilvihaun-lukuaudit).

| Tieto | Omistaja ja tarkoitus | Ehdotettu rajaus |
| --- | --- | --- |
| Käyttäjän hakutulos | Work Reportsin käyttötapaus ja käyttöliittymä | Varmasti tuodut ja jo vastaanotetut raportit, keskeytys ja seuraava toimi. Tulos perustuu operaation ja tietokannan vahvistettuun tilaan. |
| Business audit | Work Reports | Onnistunut ensituonti, sisältömuutos, toimiston lisätietojen muutos ja käsittelytilan muutos. Vähimmäisviitteet yritykseen, raporttiin, vahvistettuun toimijaan, aikaan ja tarvittavaan revisioon. |
| Operational/security-tapahtuma | Toiminnon omistava runtime/moduuli nykyisen lokitussopimuksen kautta | Turvallinen käyttötapaus, vaihe, tulos ja rajattu syykoodi. Ei raporttisisältöä tai business-tunnisteita. |

Kriittinen audit tallentuu muutoksen kanssa samaan transaktioon.
Auditin kirjoitusvirhe peruu kyseisen muutoksen.
Saman alkuperäisen uusintahaku tai muuttumattoman sisällön tallennus
ei luo uutta business-revisiota tai muutos-auditia.
Lisätietojen todellinen tyhjentäminen on muutos, jonka revisio ja jälki säilyvät.

Business-audit säilyy moduulin SQLite-tiedoissa ja kuuluu sen
varmuuskopio- ja palautussopimukseen. Sen retention-portti ja
`businessDetailed`-luokitus täsmennetään moduulissa yhteisten ohjeiden
mukaan; teknisten JSONL-tiedostojen rotaatio ei käsittele audit-tauluja.

Tekninen lokitus on best effort. Sen virhe ei peru jo onnistunutta
raportin tuontia tai tallennusta eikä muuta sitä käyttäjälle epäonnistumiseksi.
Epäselvää tuontitulosta ei ratkaista päättelemällä sitä lokista:
käytetään [vastaanoton operaation ja tallennuksen tarkistusta](reception.md#kesken-jäänyt-haku-ja-epäselvä-tallennustulos).

## Tapahtumaryhmät ja näkyvyys

Taulukko kokoaa vastuut. Haun kolme ensimmäistä riviä noudattavat
jäljempänä olevaa [hyväksyttyä tapahtumasopimusta](#haun-hyväksytty-tapahtumasopimus).
Muut moduulikohtaiset tapahtumat ovat vielä ehdotuksia. Tarkat
runtime-kytkennät viedään yhteiseen katalogiin ennen instrumentointia.

| Tapahtumaryhmä | Diagnostics | Tukipaketti | Incident-indeksi | Business audit / Activity |
| --- | --- | --- | --- | --- |
| Hakukierroksen rajattu onnistumisyhteenveto | Hyväksytty turvallinen info-projektio | Ei onnistuneita info-eventtejä | Ei | Ei auditia jokaisesta hausta; mahdolliset uudet tuonnit auditoidaan erikseen |
| Hakuyhteyden, palvelun tai siirtosopimuksen virhe | Hyväksytty vaihe ja turvallinen syykoodi | Hyväksytty warn/error-projektio nykyisellä aikarajalla | Ei pelkän ulkoisen virheen vuoksi; paikallinen tekninen lisävirhe arvioidaan alla olevan suljetun päätetapahtumasäännön mukaan | Ei business-muutosta pelkän virheen vuoksi |
| Paikallisen alkuperäisen ristiriita tai tallennusvirhe | Hyväksytty turvallinen syy ja vaihe | Hyväksytty warn/error-projektio | Vain alla hyväksytty teknisen koodin sallintalista; alkuperäisristiriita yksin ei kuulu siihen | Ristiriita ei muuta alkuperäistä eikä kirjaa onnistunutta business-muutosta |
| Todellinen oikeus-, yritys- tai suojausrajan esto | Omistavan security-tapahtuman turvallinen projektio | Sovittu security-projektio | Rajattu security-projektio tai perusteltu poissulku | Ei raakaa hylättyä raporttia auditiksi |
| Onnistunut tuonti tai toimiston muutos | Ei raportin business-audit-riviä tekniseen näkymään | Ei | Ei | Work Reportsin oma audit; Activity-liitos ehdotetaan jätettäväksi myöhemmäksi |

Luokitus käyttää yhteisiä retention-luokkia:
onnistumisyhteenveto `operationalInfo`, tekninen warn/error
`operationalWarningError`, turvallisuushavainto `securityDetailed`
ja erikseen hyväksytty minimoitu incident `longTermIncidentIndex`.
Haun tapahtumakohtainen tarkoitus, luokka ja projektiot on hyväksytty
alla; muiden tapahtumien avoimet projektiot vahvistetaan ennen toteutusta.
Hyväksytty suunnitelma ei yksin todista instrumentointia tai valmista porttia.

Info-yhteenveto ei tarkoita lokia jokaisesta onnistuneesta GET-pyynnöstä,
raportin lukemisesta tai näppäinpainalluksesta. Käyttäjän tavallinen
peruminen ja työtilan vaihtoon perustuva hallittu lopetus eivät
automaattisesti ole error- tai security-tapahtumia.
Saman virheen kirjaus eri kerroksissa erotetaan tarkoituksen mukaan;
samaa havaintoa ei monisteta ilman hyödyllistä eri vastuuta.

### Kenttien tietosuoja

Business-auditin pseudonyymit yritys-, raportti- ja toimijaviitteet
pysyvät yritys- ja permission-rajatussa auditissa. Audit ei kopioi
vanhoja tai uusia tekstiarvoja, sisältörivejä tai kokonaisia JSON-raportteja.

Teknisiin lokeihin, Diagnosticsiin ja tukipakettiin eivät kuulu:

- raporttitunniste, työntekijän UID, yritys- tai työtilatunniste
- raportin nimi, kohde, osoite, työkuvaus, viestit, muistiinpanot tai tarvikerivit
- tokenit, valtuutusotsakkeet, cursorit, niitä sisältävät URL:t tai Firestore-polut
- request/response body, SDK:n raakavirhe, stack tai paikallinen käyttäjäpolku.

Yhteisen R0-sopimuksen erikseen sallimat tekniset event-, runtime-,
operation- ja correlation-tunnisteet eivät ole business-tunnisteita.
Niitä saa käyttää vain tarkoitettuun rajattuun projektioon.
Pitkäaikaiseen incident-indeksiin ei viedä runtime-, correlation- tai
operation-tunnisteita. Raportin UUID:n nimeäminen korrelaatiotunnisteeksi
tai hashiksi ei ohita business-tunnisteiden rajaa.

Teknisen tapahtuman syy ja vaihe otetaan talteen turvallisena luokituksena
ennen yleistä käyttäjäviestiä. Vapaamuotoista metadataa ei lisätä.
Retentiota, levybudjetteja tai tukipaketin aikarajaa ei päätetä tässä
uudelleen; niitä omistavat yhteiset ohjeet.
Pilviraporttien säilytysaika on tästä erillinen päätös.

## Hakuoperaation tila ja diagnostiikka

**Työtavan soveltaminen vahvistettu 17.11.2026.** Hyväksytty tilakysely,
tilaversio, keskeytys ja 60 minuutin / 20 tuloksen säilytys suunnitellaan
sekä toteutetaan diagnostiikan ja testien kanssa rinnakkain.
Alla oleva haun tapahtumakohtainen tarkennus on hyväksytty 17.11.2026.
Tämä on suunnittelupäätös; yhteisen katalogin, runtime-tyyppien ja
lukijoiden muutokset kuuluvat myöhempään toteutuspalaan.

[Hakuoperaation vastaussopimus](local-fetch-contract.md) erottaa
käyttötapauksen tilan ja HTTP-pyynnön tuloksen. Asynkroninen virhe ei saa
kadota siksi, että start palautti jo 202:n ja myöhempi tilaluku palauttaa
200:n. Tapahtuman tuottaa omistava käyttötapaus sen havaitessa muutoksen,
ei käyttöliittymä tai jokainen saman lopputuloksen tilakysely.

| Polku | Suunniteltava havainto ja näkyvyys |
| --- | --- |
| Uuden haun vastaanotto ja vahvistettu päättyminen | Rajattu aloitus-/päätetapahtuma omistavasta runtimesta; onnistuminen Diagnosticsiin info-tasolla, ei tukipakettiin tai incident-indeksiin. Sama säilytetty start-ID ei luo toista aloitusta. Tarkat nimet ovat alla hyväksytyssä tapahtumasopimuksessa. |
| Käyttäjän peruminen tai kontekstin hallittu sulku | Turvallinen pysäytyssyy lopputapahtumaan. Tavallinen peruminen ei itsessään ole error/security-havainto eikä business-audit. |
| Turvaraja, pilvi-/sopimusvirhe tai paikallinen tallennushäiriö | Säilytä todellinen turvallinen ensisyy ja vaihe. Warn/error-luokka ja Diagnostics-/tukipaketti-/incident-projektio noudattavat alla hyväksyttyä tapahtumasopimusta. |
| Epäselvä paikallinen kirjoitus | Rajattu selvityshavainto omistavassa backendissä, kerran tilan muuttuessa. Ei vahvistettua päätetapahtumaa ennen selvitystä. Myöhempi lisävirhe ei peitä ensisyytä, eikä sen vaikutusta piiloteta tavalliseksi perumiseksi. |
| Onnistunut tilan GET tai current-luku | Ei omaa info-tapahtumaa jokaisesta kyselystä. Toistuva lopputilan luku ei luo uutta päättymis- tai virhetapahtumaa. |
| Tilakyselyn paikallinen timeout tai katkos | API-clientin tyypitetty havainto ja näkyvä epävarmuus. Renderer ei väitä pilven tai backendin epäonnistuneen eikä lähetä raakaa virhettä yleiseen lokireittiin. Backendin oikea lukuvirhe käyttää omistavaa HTTP-/runtime-ketjua. |
| Puuttuva tilatieto tai normaali tuloksen poistuminen | Ei automaattista error-, security- tai business-audit-tapahtumaa. Todellinen säilön lukuhäiriö erotetaan puuttuvasta tuloksesta; havaittu oikeusrajan rikkominen kulkee erillistä security-sopimusta. |

Muistissa olevan hakuyhteenvedon poisto ei poista teknisiä lokeja,
business-auditia tai tallennuskuittauksia. Toisaalta lokista ei rakenneta
poistunutta tilakuvaa tai luvata täydellistä hakuhistoriaa.
Säilytetty hakuyhteenveto ei ole teknisen lokin raakasisältö.

HTTP-lokituksen nykyinen `operationId` tarkoittaa allowlistattua loogista
käyttötapausta, ei tämän hakukierroksen UUID:ta. Suunnitelmaan hyväksytyt
loogiset toiminnot ovat `workReportFetch.start`, `workReportFetch.read`,
`workReportFetch.readCurrent` ja `workReportFetch.cancel`; niiden
sallinta kytketään yhteiseen katalogiin toteutuksessa. Fetch-DTO:n `operationId`:tä
ei kopioida HTTP-lokin tähän kenttään. Mahdollinen ajokohtainen tekninen
korrelaatio mallinnetaan erikseen katalogin sallimalla tavalla; se ei ole
raporttitunniste eikä uusi rendererin antama vapaamuotoinen metadata.
Tässä ei hyväksytä tunnisteen siirtoa tukipakettiin tai incident-indeksiin.
Jälkimmäiseen teknisiä korrelaatiotunnisteita ei viedä.

Sama valmistumisportti koskee moduulin listaa, avausta, alkuperäisen
katselua, kolmea tallennusta, PDF:ää ja myöhempiä käyttötapauksia.
Niiden normaalit luvut eivät tarvitse business-auditia. Todelliset
sisältö-, lisätieto- ja käsittelytilamuutokset auditoidaan omistavassa
transaktiossa. Jokaiselle uudelle tapahtumalle päätetään näkyvyys;
pelkkä logger-kutsu ei riitä valmiiksi diagnostiikaksi.

Ennen instrumentointia päivitetään samassa toteutuspalassa yhteisen
[tapahtumakatalogin](../r0-observability-event-catalog.md) soveltuvat
tyypit ja omistajat sekä [Diagnosticsin](../../modules/diagnostics.md) ja
[tukipaketin](../support-bundle-plan.md) hyväksytyt projektiot tai
perustellut poissulut.

Tuleva näyttö kattaa myös HTTP 200 / `failed` -operaation oikean
composition → loki → reader → client → UI -ketjun, sovitun tukipakettipolun,
toistuvien tilalukujen lokimäärän sekä logger-/reader-häiriön.
Testi tarkistaa kehittäjätason tarkan turvallisen syyn erikseen
suomenkielisestä palautteesta. Backendin ulottumattomuudesta syntyvää
client-havaintoa ei väitetä backendin kirjoittamaksi tapahtumaksi.

### Haun hyväksytty tapahtumasopimus

**Hyväksytty 17.11.2026.** Toimistoistunnon avauksessa tunnistettu virhe kirjataan varmistuneen hakutuloksen yhteydessä. Diagnostiikka näyttää vaiheen `cloudSession` ja turvallisen syykoodin. Sivupyynnön tai kirjoituksen aikana havaittavat virheet sekä muut alla kuvatut tapahtumat kuuluvat edelleen [haun päättämisen kokonaisuuteen](fetch-finalization.md). Tapahtumien toteutettu rajaus löytyy [tapahtumakatalogista](../r0-observability-event-catalog.md).

Nykyisen backendin tapahtumasopimuksessa nimi määrää yhden level/outcome-
parin. Siksi eri lopputuloksille on hyväksytty nimetyt tapahtumat;
uutta `cancelled`-outcomea tai vapaamuotoista loggeria ei tarvita.
Alla kaikki nimet alkavat `workReportFetch.`-etuliitteellä.

| Tapahtuma | Taso / outcome | Täsmällinen hetki ja tarkoitus |
| --- | --- | --- |
| `started` | info / success | Uusi operaatio on rekisteröity omistavaan runtimeen. Ei toistuvasta startista, joka palauttaa jo säilytetyn tilan. Ei lupaus pilvihaku- tai tallennusonnistumisesta. |
| `completed` | info / success | `completed`-päätetila julkaistaan kaikkien omistettujen töiden varmistuttua. |
| `stopped` | info / blocked | Tavallinen käyttäjän/kontekstin pysäytys on päättynyt ilman lisävirhettä. |
| `limitReached` | warn / blocked | Aika-, raportti- tai pyyntörajaan päättynyt `stopped`-tulos varmistuu ilman lisävirhettä. |
| `interrupted` | warn / failure | `failed`-päätetila odotettavan pilvi-auth-, oikeus-, verkko-, sivuaika-, rate limit-, palvelu- tai tukemattoman version syyn vuoksi, ilman paikallista lisävirhettä. |
| `failed` | error / failure | `failed`-päätetila lähdesidonnan, vastaus-/raporttisopimuksen, alkuperäisristiriidan, paikallisen tallennuksen tai sisäisen häiriön vuoksi. Myös ei-null `completionErrorCode` valitsee tämän. |
| `writeOutcomeUnknown` | error / unknown | Omistava tallennusraja havaitsee aidon kirjoitustuloksen epäselvyyden. Ei jokaisesta normaalisti odotettavasta transaktiosta tai pending-lipusta; ei tilakyselyn katkoksesta. |
| `secondaryFailure` | error / failure | Ensimmäinen erillinen myöhempi paikallinen tallennus-/selvityshäiriö havaitaan ja `completionErrorCode` asetetaan. Tapahtuma ei todista transaktion rollbackia eikä päätetilaa. |

`completed`, `stopped`, `limitReached`, `interrupted` ja `failed`
ovat keskenään vaihtoehtoisia päätetapahtumia: yksi yritys operaatiota kohti.
`writeOutcomeUnknown` ja `secondaryFailure` ovat kumpikin enintään
yksi tilasiirtymähavainto tämän operaation sisällä. Lukusilmukka,
toistuva cancel tai myöhempi saman tilan GET ei kirjoita niitä uudelleen.
Tavallinen kierros tuottaa aloituksen ja yhden päätetapahtuman.
Epäselväksi jääneelle tai prosessin päättymisessä kadonneelle operaatiolle
ei keksitä päätetapahtumaa.

Myöhempi itsenäinen runtime-/recovery-virhe käyttää omistajansa nykyistä
sopimusta; sitä ei piiloteta tämän hakutapahtumien rajan vuoksi.
Samaa virhettä eri kerroksissa ei monisteta ilman eri todistettavaa vastuuta.
Asynkroninen käyttötapahtuma ja HTTP-middleware kertovat eri rajasta:
HTTP 200 / `failed` tarvitsee haun päätetapahtuman, ei tekaistua HTTP-virhettä.

#### Tapahtumien kentät ja syyt

Omistava backend muodostaa uuden teknisen `correlationId`:n hakukierrokselle.
Se ei käytä raporttitunnistetta tai rendererin syöttämää fetch-UUID:ta
korrelaationa. Tunniste yhdistää tämän runtimen haku- ja lisähavainnot;
sitä ei palauteta uutena käyttöoikeutena tai tilakuvaan lisättävänä kenttänä.
HTTP-lokin `operationId` säilyy aiemmin kuvatun mukaisena loogisena toimintona.

Tämän perheen hyväksytty lisäkenttäjoukko ydinkenttien lisäksi on vain:

- `correlationId`: backendin generoima tekninen UUID
- `stage`: `admission`, `cloudSession`, `fetchPage`, `validatePage`,
  `compareOriginal`, `persistReport`, `resolveWrite` tai `finalize`
- `durationMs`: ei-negatiivinen turvallinen kokonaisluku; päätetapahtumalla
  aika operaation alusta; aloituksella 0. Kirjoituksen selvitys voi jatkua
  haun työbudjetin yli.
- `primaryReasonCode`: hyväksytty ensisyyn enum; puuttuu `started`- ja
  `completed`-tapahtumista, muissa pakollinen; ei vapaata tekstiä
- `completionErrorCode`: vain `secondaryFailure`- ja `failed`-tapahtumassa
  hyväksytyn päättämissopimuksen rajattu enum; `failed`:ssa null sallitaan,
  `secondaryFailure`:ssa arvo on aina ei-null
- `errorCode`: tapahtumakohtainen suljettu tekninen syy vain
  `interrupted`, `failed`, `writeOutcomeUnknown` ja `secondaryFailure`
- `sideEffectState`: `none`, `committed` tai `unknown` alla olevan
  tämän käyttötapauksen täsmennyksen mukaan.

Kenttien mukanaolo validoidaan tapahtumakohtaisesti, ei kaikille sallittuna
metadata-objektina. Muut nimetyt kentät ovat pakollisia, paitsi yllä
nimenomaisesti muilta tapahtumilta poissuljetut kentät.
`started` käyttää vaihetta `admission` ja sivuvaikutusta `none`;
`completed` ja `stopped` käyttävät `finalize`:a.
Virheen tekninen koodi ja sen vaihe jäädytetään samasta havainnosta.
Päätetapahtuman stage kuuluu sen ensimmäisen teknisen virheen vaiheeseen;
jos ensisyy oli tavallinen pysäytys ja tekninen koodi kuvaa lisävirhettä,
myös stage kuuluu lisävirheelle. Rajatapahtuma säilyttää rajan havainneen
vaiheen. Myöhempi `resolveWrite` tai `finalize` ei korvaa näitä vaiheita.
Vain aidosti luokittelematon ensisyy käyttää havaintohetken viimeistä
turvallisesti vahvistettua vaihetta, eikä se todista juurisyytä.
`writeOutcomeUnknown` käyttää omaa havaintovaihettaan `resolveWrite`.
Lisävirhe voi olla `persistReport`- tai `resolveWrite`-vaiheessa.
Syy ei määräydy pelkästä vaiheesta.

Tekninen ensivirhe säilytetään ennen yleistä UI-muunnosta.
Hyväksytyt uudet tarkentavat koodit:

| Tekninen koodi | Rajattu merkitys |
| --- | --- |
| `WR_FETCH_LOCAL_WRITE_FAILED` | Omistavan raporttikirjoituksen tekninen virhe; SQL, tiedostopolku ja raakapoikkeus eivät kulje mukana. |
| `WR_FETCH_AUDIT_WRITE_FAILED` | Samaan transaktioon kuuluvan business-auditin kirjoitusvirhe. Rollback on varmistettava erikseen. |
| `WR_FETCH_WRITE_OUTCOME_UNKNOWN` | Omistavan raporttitransaktion commit/rollback-tulosta ei pystytä vahvistamaan. |
| `WR_FETCH_ROLLBACK_FAILED` | Omistetun raporttitransaktion rollback epäonnistui; tulosta ei arvata. |
| `WR_FETCH_RESULT_READ_FAILED` | Omistetun kirjoitustuloksen varmistusluku epäonnistui. Tämä ei ole käyttöliittymän tavallinen status-GET. |
| `WR_FETCH_LIFECYCLE_FAILED` | Omistetun haun päättämisen paikallinen elinkaarihäiriö. |
| `WR_FETCH_LOCAL_ORIGINAL_INVALID` | Kohdassa 4 hyväksytty tuetun paikallisen alkuperäisen todettu kelvottomuus; vaihe compareOriginal, julkinen syy WR_FETCH_INTERNAL_ERROR. |

Muut tekniset syyt käyttävät hyväksytyn hakuvastauksen rajattuja virhesyitä,
kun kyseinen syy on todella tunnistettu; tuntematon ensisyy käyttää
`WR_FETCH_INTERNAL_ERROR`:a. Normaaleja cancel-/limit-koodeja ei muuteta
errorCodeksi. `writeOutcomeUnknown` käyttää aina
`WR_FETCH_WRITE_OUTCOME_UNKNOWN`:ia.
Lisävirhetapahtuman tekninen koodi kuvaa lisävirhettä, ja ensisyy
säilyy sen erillisessä `primaryReasonCode`-kentässä.
Päätetapahtuman tekninen koodi säilyttää ensimmäisen teknisen virheen;
jos ensisyy oli tavallinen pysäytys, tekninen koodi kuvaa lisävirhettä.
Tuntematonta ensimmäistä virhettä ei korvata myöhemmällä tunnetulla syyllä.

Sivuvaikutustila kuvaa tämän hakukierroksen havaittuja paikallisia vaikutuksia:

- `unknown`, jos jokin omistettu kirjoitustulos on vielä selvittämättä
- muuten `committed`, jos vähintään yksi uusi alkuperäinen on tämän
  kierroksen varmasti tallentama; se ei tarkoita koko haun valmistumista
- muuten `none`, kun tämän kierroksen uusia committeja ei syntynyt ja
  kaikki mahdolliset kirjoitukset on selvitetty.

Koko hakua ei merkitä `rolledBack`:ksi yhden raportin rollbackin takia.
Päätetapahtuma ei saa `unknown`:ia, koska se julkaistaan vasta selvityksen
jälkeen. Loggerin häiriö ei vaihda business-sivuvaikutusta.

#### Näkyvyys ja säilytys

| Projektio | Hyväksytty rajaus |
| --- | --- |
| Paikallinen tyypitetty operational-loki | Yllä määritellyt kentät ja nykyinen validoitu app/build/runtime-konteksti. Ei hakulaskureita, business-tunnisteita tai sisältöä. |
| Diagnostics | Kaikkien kahdeksan nimetyn tapahtuman uudelleenvalidoitu turvallinen projektio; paikallinen tekninen ajokorrelaatio sallitaan. Normaali luku vaatii nykyisen Diagnostics-oikeuden. |
| Tukipaketti | Vain tämän perheen warn/error-tapahtumat nykyisen 30 päivän valinnan kautta. Turvalliset vaihe-, syy-, lisäsyy-, kesto- ja sivuvaikutuskentät sekä nykyinen sallittu build-konteksti. Ei fetch-/correlation-/runtime-tunnisteita tai laskureita. Ensisyy säilyy esimerkiksi lisävirheessä, vaikka perumisen info-tapahtuma ei kuulu pakettiin. |
| Incident-indeksi | Vain `failed`-päätetapahtuman jäljempänä luetellulla teknisellä koodilla todennettu paikallinen virhe nykyiseksi minimoiduksi tapahtumaksi. Ei korrelaatiota, vaihetta, lisäsyypayloadia tai laskureita. Ei erillistä unknown-/secondaryFailure-kopiota samasta havainnosta. |
| Business audit ja Activity | Ei näistä teknisistä hakutapahtumista. Varsinaiset raporttien tuonnit ja toimiston muutokset pysyvät omassa auditissaan; Activity-liitos on erillinen jatko. |

Raja-, tavallinen verkko-/auth-/palveluhäiriö, normaali keskeytys ja
ensisijaisesti ulkoisen vastauksen kelvottomuus eivät kuulu hyväksyttyyn
pitkäaikaiseen incident-indeksiin. Todellinen security-rajan esto noudattaa
omistavaa security-sopimusta, ei synny pelkästä tavallisesta 404:stä.
Incidentiin hyväksytään vain omistavassa paikallisessa rajassa todettuja
koodeja `WR_FETCH_STORAGE_FULL`, `WR_FETCH_LOCAL_WRITE_FAILED`,
`WR_FETCH_AUDIT_WRITE_FAILED`, `WR_FETCH_ROLLBACK_FAILED`,
`WR_FETCH_RESULT_READ_FAILED`, `WR_FETCH_LIFECYCLE_FAILED` ja kohdassa 4
hyväksytty `WR_FETCH_LOCAL_ORIGINAL_INVALID`.
Pelkkä alkuperäisten ero `WR_FETCH_ORIGINAL_CONFLICT` ei todista paikallista
eheysvirhettä: molemmat alkuperäiset voivat olla rakenteeltaan ehjiä.
Se ja yleinen `WR_FETCH_INTERNAL_ERROR` eivät siksi yksin kelpaa tähän
minimoituun projektioon. Niiden error-tason Diagnostics-/tukinäkyvyys säilyy.
Minimoitu indeksi käyttää vain päätetapahtuman jo vahvistettua teknistä
`errorCode`:a, jos se kuuluu yllä olevaan sallintalistaan. Karkeasta
`completionErrorCode`:sta ei päätellä tarkempaa koodia eikä tapahtumaa
rakenneta takaisin lokien korrelaatiolla. Kun ensisyy oli tavallinen
peruminen, päätetapahtuman tekninen koodi kuvaa jo todettua lisävirhettä.
Jos taas ensimmäinen tekninen virhe ei kuulu sallintalistaan, myöhempi
paikallinen lisävirhe säilyy tämän ensiversion detailed-, Diagnostics- ja
tukiprojektiossa ilman erillistä pitkäaikaiskopiota. Tämä on tarkoituksellinen
poissulku, ei syyn vaihtaminen. Yhden hakukierroksen havainto indeksoidaan
vain kerran.

Info käyttää nykyistä `operationalInfo`-luokkaa, warn/error
`operationalWarningError`:ia ja sallittu minimoitu incident
`longTermIncidentIndex`:iä. Yhteisiä säilytysaikoja tai levybudjetteja
ei muuteta. Haun 60 minuutin tulossäilytys on edelleen eri asia.

Tämän uuden tapahtumaperheen tarkat kenttä-/syykytkennät, lukuprojektiot
ja perustellut poissulut kirjataan yhteisiin omistajaohjeisiin ennen
instrumentointia osana hyväksytyn sopimuksen toteutusta. Tuntemattomien kenttien
läpivienti ei ole yhteensopivuusratkaisu.

#### Yhteinen hyväksyntänäyttö toteutuksessa

Tarkistetaan yksi koherentti ketju aidosta käyttötapauksen compositionista
tyypitettyyn tapahtumaan, JSONL-writeriin, uudelleenvalidointiin, HTTP/client-
projektion kautta Diagnostiikkaan ja tarkoitettuun tukipakettiin.
Testeissä assertion tarkistaa täsmällisen teknisen koodin, kun UI-testissä
tarkistetaan turvallinen suomenkielinen palaute.

Kilpailumatriisi kattaa cancel ensin / virhe ensin, myöhäisen commitin,
hallitun rollbackin, aidon lisävirheen, pending-tilan ja loggerin häiriön.
Varmistetaan myös, että normaali transaktion odotus ei tuota
`writeOutcomeUnknown`:ia, toistuva GET/cancel ei monista tapahtumia
eikä info-/pending-/secondary-tapahtuma päädy incidentiin väärää polkua.
Tukipaketin vastaanottaja validoi myös tämän perheen uudelleen.
Loggerin tai tukiprojektion epäonnistuminen ei muuta jo vahvistettua
raporttitallennusta tai sen suomenkielistä onnistumistietoa.

### Hyväksytty käynnistyslupa

**Hyväksytty 17.11.2026. Ei toteutusta.**
[Myöhäisen käynnistyksen eston sopimus](fetch-start-admission.md) lisää
paikallisen valmistelupyynnön, mutta ei uutta hakuoperaation tilaa tai
yhdeksättä tapahtumaa yllä hyväksyttyyn perheeseen. Luvan myöntäminen ei
ole `started`: haku alkaa vasta rekisteröinnistä. Hyväksytty HTTP-lokin
looginen nimi on `workReportFetch.prepareStart`; sallinta kytketään
yhteiseen katalogiin toteutusvaiheessa.

Lupaa, fetch-UUID:ta tai raakapyyntöä ei viedä lokiin. Normaali luvan
vanheneminen, korvaaminen tai myöhäisen pyynnön torjunta ei yksin ole
error-/security-tapahtuma tai business-audit. Aidot tekniset häiriöt
käyttävät omistavaa virheketjua. Hyväksytty testimatriisi kattaa
kertakäyttöisyyden, vanhenemisen, vastausten katoamisen, myöhäiset
valmistelut sekä ylläpidon ja runtimen sulun. Näitä ei ole vielä toteutettu.

## Diagnostiikkaketjun valmistumisehto

Uuden paikallisen tapahtumaperheen toteutuspala kattaa:

1. Omistavan käyttötapauksen tyypitetyn tapahtuman ja tuotannon composition-kytkennän.
2. Katalogin, writerin ja kenttien validoinnin.
3. Diagnostics-readerin uudelleenvalidoinnin sekä tarkoituksellisen projektion.
4. HTTP-sopimuksen, API-clientin strict parserin, i18n-tekstit ja Diagnostiikka-UI:n.
5. Tukipaketin ja incident-indeksin erillisen sisällytyksen tai perustellun poissulun.
6. Retention-luokan ja writer-/reader-/audit-virheiden käsittelyn.

Pelkkä writerin yksikkötesti tai testiin injektoitu spy ei todista
tuotantokytkentää. Ainakin edustava oikean käyttötapauksen virhe
todennetaan ketjuna: turvallinen syy ja vaihe → tallentunut tapahtuma →
validoitu projektio → käyttöliittymä ja tarkoitettu tukipakettipolku.
Myös kielletyn tai tuntemattoman tapahtuman torjunta testataan.
Tuntemattoman eventin hiljainen katoaminen readerissa ei ole
uuden tapahtumaperheen hyväksyttävä integraatiotulos.

Lokituksen tai lukijan häiriö ei saa näyttää terveeltä tyhjältä historialta.
Käytetään omistavan runtimen nykyistä failure sink- ja lukutilasopimusta;
backendin, mainin ja pilven häiriöitä ei oleteta saman adapterin kattamiksi.
Rikkoutuneeseen writeriin ei kirjoiteta rekursiivisesti uutta virhettä.

## Tekniset koodit ja käyttäjäviestit

Omistajan vahvistama vaatimus: Gitissä olevat testit ja CI:n vikojen
selvitys säilyttävät täsmälliset kehittäjätason virhekoodit.
Pelkkä käyttäjän yleinen ”tallennus epäonnistui” ei riitä testin
odotusarvoksi tai diagnostiikan turvalliseksi syyluokaksi.
Käyttäjälle esitettävä suomenkielinen viesti testataan erikseen.
[Sisältötallennuksen hyväksytty vastaussopimus](local-response-contract.md)
nimeää ensimmäiset Work Reportsin julkiset ja tekniset koodit.
Niitä ei ole vielä toteutettu. Myös lisätietojen ja käsittelymerkinnän
laajennus sekä sen kenttäkoodit on hyväksytty samassa dokumentissa.

Lähdekoodista tarkistettu 16.11.2026:

- [Yleisen HTTP-virheen testi](../../../apps/backend/src/http/appHttpErrorHandling.test.ts)
  tarkistaa turvallisen HTTP-vastauksen sekä `HTTP_HANDLER_FAILED`-koodin
  Diagnosticsissa ja tukipaketissa.
- [Laskun lähetyksen testi](../../../apps/backend/src/composition/invoicingSmtpComposition.test.ts)
  tarkistaa koodin `INVOICE_DELIVERY_COMMITTED_READ_FAILED` ja toteutuneen
  sivuvaikutuksen. [Selainketjun testi](../../../apps/e2e/tests/web/invoiceCommittedDeliveryJourneys.spec.ts)
  tarkistaa suomenkielisen palautteen sekä teknisten yksityiskohtien puuttumisen.
- [EkyApiError](../../../packages/api-client/src/http.ts) säilyttää statuksen
  ja vastausbodyn. [Nykyinen moduulikohtainen virhelukija](../../../packages/api-client/src/companySettings/companyEmailSecretError.ts)
  näyttää mallin suljetun koodisopimuksen tarkistamisesta.
  [MessageBanner](../../../apps/web/src/shared/ui/MessageBanner.tsx) omistaa
  yhteisen esityksen, ei virhekoodin tulkintaa.
  Suomenkieliset tekstit kuuluvat [nykyiseen i18n-karttaan](../../../apps/web/src/i18n/fi.ts).

Nämä ovat lähdehavaintoja olemassa olevasta rakenteesta, eivät tämän
suunnitteluvuoron testiajoa tai näyttöä toteutetusta Työraportit-moduulista.
Work Reports tarvitsee oman HTTP-muunnoksen, suljetun client-lukijan,
i18n-kartan ja kytkennän nykyiseen tapahtumakatalogiin.

Tuleva testi tarkistaa erikseen domain/application-syyn, julkisen
status–koodi-parin, turvallisen operational-koodin ja sivuvaikutustilan
sekä UI-tekstin ja sallitun seuraavan toimen. Vakava tallennushäiriö
todennetaan myös kannan ja kuittauksen tilasta. Koodin tarkistus ei
yksin todista rollbackia tai committia. Turvallinen tarkka ensisyy
säilyy ennen yleistä käyttäjäpalautetta; lokitushäiriö ei korvaa sitä.

Testin assertion ja julkinen CI-tuloste ovat eri vastuita.
[Nykyinen E2E-reportteri](../../../apps/e2e/scripts/safeCiReporter.mjs)
välittää rajatun tuloksen ja lähdesijainnin; se ei automaattisesti tulosta
jokaista sovelluksen syykoodia. Work Reportsin sopimustestit nimetään
turvallisen koodin ja tilanteen mukaan ja assertion tarkistaa tarkan koodin.
Tarvittava CI-näkyvyys kytketään nykyiseen sallittuun raportointiin,
ei raakavirheen konsolitulostukseen tai omaan uuteen reportteriin.
Unit-/Vitest-reportterien ja E2E:n tulostuspolkuja ei oleteta samoiksi.

[Salatun CI-tutkimusaineiston sopimus](../ci-encrypted-evidence.md)
omistaa rajatun synteettisen ensivirheen erillisen keräyksen.
Raporttisisältö, token, SQL, raakapino tai konekohtainen havainto
ei kuulu tavalliseen julkiseen CI-tulosteeseen, API-virheeseen tai UI:hin.
Turvallinen tekninen koodi voidaan näyttää sovitussa kehittäjän
testipalautteessa ilman näitä tietoja.

## Kohdan 5 hyväksytty näkymä- ja elinkaarisopimus

[Hyväksytty kohdan 5 suunnitelma](desktop-views-and-lifecycle.md#virheet-diagnostiikka-ja-tuleva-näyttö)
kokoaa autosaven, close-kontrollin, näkymäkontekstin ja haun pitkäikäisen
omistuksen testit. WR_CONTEXT_CHANGED ja WR_FETCH_CURSOR_INVALID ovat
hyväksytty kohdassa 5; niiden toteutus suljettuun katalogiin ja
client-enumeihin tehdään rajatussa toteutuspalassa. Kohdassa 4 hyväksytty
WR_FETCH_LOCAL_ORIGINAL_INVALID on erillinen jo sovittu suunnittelutarkennus.

## PDF:n tekninen sopimus

[Hyväksytty kohdan 6 sopimus](pdf-preview-contract.md) omistaa yhden PDF-sisältöhetken,
mainin resurssin, tulostuksen ja tiedostoviennin teknisen näytön.
Ajan/tavujen/fonttien, väärän senderin/kontekstin, writerin
publication-admissionin ja turvallisten vientitulosten testit rakennetaan
toteutuksen rinnalla. Natiivin tulostusdialogin avaus ja katselimen sisäisen
download/save-toiminnon esto todennetaan erikseen; vientitesti ei korvaa
kumpaakaan. PDF-virhe ei muutu tallennuksen selvitystilaksi.
Operational-syyt ja projektiot katselmoidaan nykyiseen
R0-katalogiin; mitään uutta tapahtumaperhettä ei väitetä toteutetuksi.

Näyttö kattaa myös muodostuksen puuttumisen ilman Avaa PDF -painallusta,
yhden rajatun main-puskurin täsmätavut, välimuistieston, osoitteiden
mitätöinnin sulussa ja restartissa sekä sen, ettei esikatselu luo
levykopiota tai kuulu backuppiin, palautuspisteeseen tai tukipakettiin.
Laskujen sisäinen storage, käyttäjän ulkoinen arkistokansio ja sen retry-
journal eivät muutu työraportin avaamisesta. Tavallinen raporttitietojen
SQLite-varmuuskopiointi säilyy mukana.

## Android ja pilvi

Samat sisältö- ja salaisuusrajat koskevat Androidin lokitusta ja
Functionsien teknisiä tapahtumia. Kummallekin runtime omistaa oman
alustasovittimen. Paikallisen desktopin JSONL-writeria ei siirretä
sellaisenaan Androidiin tai pilveen.

[Hyväksytty Androidin toimitussopimus](android-delivery.md#diagnostiikka-ja-tuleva-näyttö)
kokoaa kohdan 3 katko-, uusinta- ja yritysrajatapaukset sekä turvalliset
tekniset syyt. Ne eivät ole vielä toteutettuja tapahtumia tai testejä.
Androidin toimitusmalli ja backup-/siirtorajaus hyväksyttiin kohdassa 3;
tapahtumien tarkat nimet ja sovitinkytkennän näyttö säilyvät toteutusvaiheessa.

Toteutussopimus nimeää mm. lähetyksen lukituksen, jonotuksen,
pilvitallennuksen ja pysyvän hylkäyksen turvalliset tapahtumat.
Normaali verkon odotus ei tuota jatkuvaa virhelokitulvaa.
Auth-, App Check- ja SDK-virheitä ei dumpata sisältöineen.

Pilvialustan pyyntölokit, poikkeuslokit ja niiden säilytys tarkistetaan
oikean ympäristön kokeessa. Sovelluksen oma redaktointi ei yksin todista
alustan lokien turvallisuutta.
Ensiversioon ei suunnitella pilvilokien latausta desktopin Diagnosticsiin
tai uutta etätelemetriaa. Desktop näyttää oman pilviadapterinsa turvalliset
havainnot; pilven tarkempi ylläpitoselvitys tehdään erillisellä valtuudella.

### Toimiston pilvihaun lukuaudit

**Hyväksytty 23.11.2026.** Ylläpitäjän pitää pystyä selvittämään myös
kelvollisella toimiston istunnolla tehty haku, vaikka kyseinen pyyntö
olisi tullut muualta kuin toimiston desktopista. Functions kirjaa
onnistuneesta [toimiston hakuvastauksesta](read-api.md) palvelimen
vahvistaman tilin ja yrityksen sisäiset viitteet, palvelimen UTC-ajan
sekä kyseisessä vastauksessa luovutettavien raporttien määrän.
Sivutuksessa määrä koskee yhtä sivua. Tyhjän sivun määrä on nolla.
Saman sivun uusintahaku on uusi käyttökerta. Summasta ei voi päätellä
eri raporttien määrää tai sitä, mitä desktop lopulta vastaanotti.

Lukuaudit on vain valtuutetun pilviylläpidon luettavissa. Se ei sisällä
raporttitunnisteita, nimiä, sisältöä, tokeneita eikä kursoreita.
Tilin ja yrityksen viitteitä ei kopioida teknisiin lokeihin, desktopin
Diagnostiikkaan tai tukipakettiin. Toimiston oikeus hakea raportteja
ei anna pääsyä auditiin. Audit kuvaa tilin käyttöä palvelussa.
Desktopin ensituonnin vahvistaa paikallinen SQLite-tallennus.

**Hyväksytty säilytys ja luovutus.** Merkintä säilytetään **12 kuukautta**
kyseisen haun palvelinajasta ja poistetaan automaattisesti. Ennen pilottia
todennetaan lukuoikeus ja poisto. Raporttidokumentin 365 vuorokauden
määräaika lasketaan erikseen sen ensimmäisestä vastaanotosta.

Functions muodostaa ja validoi sivun, varmistaa lukumerkinnän pysyvän
tallennuksen ja aloittaa vasta sitten HTTP-onnistumisvastauksen.
Epäonnistunut tai epäselvä auditkirjoitus palauttaa
`503 service_unavailable` ilman raporttidataa tai jatkokursoria.
Desktop päättää kierroksen, säilyttää aiemmat tuonnit ja näyttää sovitun
[palveluhäiriöviestin](read-api.md#virheet-ja-käyttäjän-seuraava-toimi).
Toimisto voi käynnistää uuden haun alusta. Tavallisen teknisen lokin
kirjoitusvirheessä sivu voidaan palauttaa, kun pakollinen lukumerkintä
on varmasti tallessa. Jos yhteys katkeaa sen jälkeen, merkintä kertoo
palvelun hyväksymästä luovutuksesta. Vastaanotto vahvistetaan desktopissa.

Estojen hälytyksellä on oma [pilotin kynnys ja laskentasääntö](cloud-access-and-limits.md#kursorin-suojaus-ja-diagnostiikan-näyttö).

### Ensimmäisen kylppäriraportin lokitarkistus

Paikallisen 0.3.2-pohjan emulaattoriajo todensi kohdan 4 molemmat pilven
virhevastaukset sekä onnistuneen uuden haun. Hylkäyksessä aiempi merkintä
säilyi muuttumattomana. Vahvistuksen katoamisessa ensimmäinen merkintä löytyi
ennen uutta hakua. Paikallinen jatkokoe varmisti, että teknisen lokin
kirjoitusvirheessä toimisto saa auditoidun sivun. Se tarkisti myös
lukuauditin 12 kalenterikuukauden määräajan ja turvahylkäysten hälytyskynnyksen.
Desktopin ensituonti, pilvialustan lokit, ylläpitäjän saama ilmoitus ja
Firestoren fyysinen poisto todennetaan pilotissa. [Toistettava koe](../../../apps/work-report-relay/README.md)

1. Lähetä [kolmen päivän kylppäriraportti](cloud-relay.md#json-esimerkki-monipäiväisestä-raportista).
   Katkaise vastaus ensimmäisen pysyvän pilvitallennuksen jälkeen.
   Varmista emulaattorissa yksi alkuperäinen ja uusinnalle sama kuittaus
   ensimmäisine vastaanottoaikoineen. Kun sovellukset on kytketty,
   tarkista tabletilla jonotus, uusinta ja kuittaus sekä desktopissa
   yksi ensituonti myös toisen hakukierroksen jälkeen.
2. Tee sallittu toimistohaku ja kokeile samaa hakua työntekijän tilillä.
   Tarkista sallitun sivun viitteet, aika ja määrä rajatusta lukuauditista.
   Estosta tulee oikea syy hylkäysten seurantaan. Testaa hälytysrajan
   molemmat puolet, aikaikkuna, tavallinen istunnon uusinta ja yhden
   ilmoituksen perillemeno jatkuvasta tilanteesta.
3. Tarkista sovellusten tekniset lokit ja desktopin tukipaketti.
   Kylppärin osoite, työntekijän viesti ja tunnusten salaiset arvot
   eivät saa näkyä niissä. Tarkista oikeassa pilvitestiympäristössä
   myös alustan [pyyntölokit ja lokiviennit](cloud-read-integrity.md#jatkosivun-pyyntö-ja-lokiraja).
   Varmenna Firestoren Data Access -lokien lukuasetukset synteettisen
   dokumentin suoralla ylläpitoluvulla ja tarkista merkinnän näkyvyys.
   [Firestoren auditoitavat operaatiot](https://docs.cloud.google.com/firestore/native/docs/audit-logging)
4. Aiheuta pakollisen lukumerkinnän tallennusvirhe ja erikseen epäselvä
   tallennustulos. Kummassakin desktop saa 503:n ja sivulta siirtyy nolla
   raporttia. Tarkista erikseen jo tuodun sivun säilyminen, uuden
   manuaalisen haun onnistuminen ja tavallisen teknisen lokin häiriö.
   Todista automaattinen poisto synteettisillä lukumerkinnöillä
   12 kuukauden määräajan kummaltakin puolelta.

## Haun rajojen ja pysäytyksen tuleva näyttö

[Hakubudjetti](read-api.md#hyväksytyt-haun-aika--ja-määrärajat), uusintamalli ja
[peruminen](reception.md#perumisen-ja-aikarajan-tarkennus) on hyväksytty
17.11.2026. Hyväksyntä on suunnittelupäätös, ei toteutus- tai testinäyttö.
Tuleva näyttö kattaa:

- hidas sivu, kesken bodyn umpeutuva aika ja vanha vastaus pysäytyksen jälkeen
- normaali pieni aineisto sekä satoja enimmäiskokoisia raportteja
  lähdemetadatalla; 20 raportin määräkatto ei ohita 1 MiB:n sivurajaa
- tarkka raportti- tai pyyntöraja ja tyhjä loppusivu verrattuna oikeasti
  lisätyötä vaativaan sivuun; aiemmat toistot kuluttavat raporttibudjettia
- yksi sallittu 401-uusinta, toinen 401, 403, 429 ja 5xx; budjetit eivät
  nollaudu eikä poistunutta oikeutta palauteta uusimissilmukalla
- peruminen ennen transaktiota, transaktion aikana ja commitin jälkeen;
  vain varmasti tiedossa olevat määrät pääsevät lopulliseen palautteeseen
- kierroksen aikaraja ja workspace/logout/restore: omistettu kirjoitus
  selvitetään ja vanha tulos eristetään uudesta työtilasta.

Luvut ja hidas aineisto ovat suunnittelun lähtökohtia. Tässä ei ole
ajettu hakua, Firebase-kokeita tai sovellustestejä. Tarkat testit
sijoitetaan alla olevan testivastuujaon mukaan.

## Tilakyselyn ja hakuyhteenvedon tuleva näyttö

[Tilakysely, tilaversio ja säilytys](local-api.md#hyväksytty-tilakysely-ja-näkymän-elinkaari)
on hyväksytty 17.11.2026. Toteutuksen näyttö suunnitellaan samoihin
testivastuisiin, ei erilliseksi rinnakkaiseksi testirungoksi:

- Yksi paikallinen tilakysely kerrallaan; 5 sekunnin aikakatkaisu ja
  5 / 10 / 30 sekunnin rajatut uusinnat eivät peru tuontia, tee pilvilukua
  tai käynnistä uutta POSTia. Pysyvä lukuvirhe ei jää uusintasilmukkaan.
- Näkymän piilotus, paluu ja havaitsijan vaihto: vanha vastaus ei vaihda
  operaatiota tai kontekstia. Piilottaminen ei nollaa häiriöuusintojen rajaa.
- Vanhat käynnistys-, tila- ja perumisvastaukset eivät ohita uudempaa
  tilaversiota; päätetila julkaistaan vasta kirjoitusten selvityttyä ja
  pysyy muuttumattomana. Varmistetut laskurit eivät pienene.
- Nykyisen/viimeisimmän operaation luku ei paljasta toisen toimijan tai
  yrityksen tilaa; sen 4 KiB:n vastausraja ja paikallinen valtuutus pätevät
  myös pilvi-istunnon puuttuessa.
- 60 minuutin aika- ja 20 tuloksen määräkatto sekä runtimen päättyminen:
  aktiivinen tai epäselvä operaatio ei katoa siivouksessa. Rajat testataan
  ohjatulla kellolla ja synteettisillä tiloilla, ei tunnin odotuksella.
- Poistunut tai tuntematon tila ei muutu nollatulokseksi, automaattiseksi
  käynnistykseksi tai väitteeksi ettei haku tapahtunut. Raportit, toimiston
  muutokset, audit ja tallennuskuittaukset eivät poistu hakuyhteenvedon mukana.

Tässä ei ole toteutettu kyselyajastinta, tulossäilöä tai näitä testejä.

## Testit jokaisen toteutuspalan rinnalla

| Toteutuspala | Samassa palassa tehtävä näyttö |
| --- | --- |
| Raportin kentät ja siirtosopimus | Yhteiset synteettiset hyväksyttävät ja hylättävät JSON-tapaukset Androidille, pilvelle ja desktopille; sadasosat, Unicode, yksiköt ja kumulatiiviset kokorajat. |
| Pilven lähetys ja haku | Emulaattorissa oikeudet, väärä yritys/tekijä, sama lähetys uudelleen, eri sisältö samalla tunnisteella, sivutus ja pysäyttävät virheet; oikean ympäristön auth/IAM/App Check -näyttö erikseen. |
| Paikallinen vastaanotto | SQLite-transaktiot, toisto, ristiriita, keskeytys ennen/jälkeen commitin, väärä työtila ja vanhan hakutuloksen esto; luokittelu ja diagnostiikkaketju. |
| Lista ja muokkaus | Laskutuksen mukainen rivimäärävalinta, lajittelu, kenttävirheet, autosave, Takaisin ja hylkäys, rinnakkaiset sisältö-/lisätieto-/tilamuutokset, epäselvä tallennus sekä auditin rollback. |
| Alkuperäisen erillinen katselu | [Hyväksytyn lukukatselun](local-read-contract.md#katselun-tuleva-hyväksyntänäyttö) mukainen muuttumaton sisältö, kirjoitukseton avaus ja paluu, keskeneräinen syöte, erillinen tallennuspalaute, lukuvirheet ja yritysraja. |
| Listan hakupyynnöt | [Hyväksytyn hakusopimuksen](local-list-query.md#tuleva-näyttö) mukaiset suodatus/lajittelu ennen sivutusta, Unicode, rajat, yrityseristys ja vanhan vastauksen esto. |
| PDF ja tulostus | [Hyväksytyn PDF-suunnitelman](pdf-and-print.md#vielä-täsmennettävä-ja-tuleva-näyttö) mukainen koko teksti, sivunvaihdot, täsmällinen sisältöhetki, tallennuksen varmistus, turvallinen Electron-katselu ja käyttäjän tiedostovienti. |
| Androidin luonnos ja lähetysjono | Monipäiväinen offline-luonnos, lähetyksen lukitus, Room/ajastuksen välinen katko, restart, retry samalla sisällöllä ja tunnuksenvaihdon eristys. |
| Desktopin elinkaari ja palautus | [Hyväksytyn kohdan 4 sopimuksen](desktop-storage-and-recovery.md#toteutuksen-rinnalla-kerättävä-näyttö) mukaiset kahdeksan taulua, historialliset kuittaukset/prefixit, kelvollinen keskeneräinen työversio ja virheellinen candidate; sulku, työtilan vaihto ja paketoitu backup → inspect → restore → restart → compare; nykyinen laskutus säilyy toimivana. |
| Koko ketju | Käytä [katselmuksen kylppäriraporttia](README.md#koko-ketjun-katselmus) Androidista PDF:ään, myös kadonneen kuittauksen jälkeen. Käytä erillistä viestiraporttia vähimmäissisällön tapauksessa. |
| Pilotin hakumäärä | Vertaa yrityksen arvioitua 365 vuorokauden määrää, täyden haun kestoa ja sivupyyntöjä [hakubudjettiin](read-api.md#hyväksytyt-haun-aika--ja-määrärajat). Raja koskee myös jo tuotuja raportteja. |

Invariantit testataan kattavasti alimmalla sopivalla tasolla.
E2E todistaa valitut kerrosten väliset polut eikä korvaa domain- tai
integraatiotestejä. Androidin ja TypeScriptin yhteinen sopimusnäyttö
ei edellytä yhteistä runtime-kirjastoa tai uutta riippuvuutta.

Yksikkö- ja komponenttitestit sijoitetaan testattavan vastuun viereen.
Usean kerroksen system-/web-/Electron development -testit käyttävät
nykyistä `apps/e2e`-ympäristöä; hardened packaged -näyttö säilyy desktopin
omistuksessa. Androidin ja Functionsien testien tarkat polut päätetään
niiden hyväksyttävän sovellusrakenteen yhteydessä.
Koodia tai testitiedostoja ei luoda tässä suunnittelupalassa.

Jokaisen checkpointin jälkeen ajetaan kohdetestit. Ehyen kokonaisuuden
kohdalla tehdään laajemmat tarkistukset yhteisen testausohjeen mukaan.
Uutta moduulia toteutettaessa päivitetään nykyinen E2E-matriisi ja
integraatiomatriisi vastaamaan todellisia sopimuksia ja näyttöä.
Ensivirhe, rajattu uusinta ja mahdollinen poikkeus säilytetään
[testausohjeen](../../ai/testing-rules.md#ensivirhe-uusinta-ja-rajattu-poikkeus) mukaan.

Nykyisen eristetyn E2E-ajon ulkoisen verkon esto säilyy.
Emulaattori- ja oikean pilviympäristön kokeet rajataan erikseen
synteettisillä tiedoilla; ne eivät oikeuta tuotantotunnusten käyttöä
tavallisissa testeissä. Olemassa olevat testit eivät yksin todista uutta
Työraportit-moduulia valmiiksi.

Kunkin palan ja lopun kattavuuskatselmuksessa tarkistetaan testien
vastuut ja tarpeeton toisto. Sama sääntö domain-, SQLite-, HTTP- ja
käyttäjäpolkutestissä voi todistaa eri rajaa, joten sitä ei poisteta
pelkän samankaltaisen nimen tai testisyötteen vuoksi. Yhdistä vain
samaa käyttäytymistä samalla tasolla todistavat tarpeettomat kopiot;
säilytä permission-, yritysraja-, atomisuus- ja palautumisnäyttö.

## Turvallisuusrajat ja niiden todentaminen

Omistaja vahvisti 17.11.2026 turvallisuuden ensisijaisuuden.
Nykyiset syöte-, oikeus- ja turvallisen esittämisen velvoitteet koskevat
myös jokaista uutta raporttireittiä. [Pilvisivutuksen ja
vastaanoton tarkennus](cloud-read-integrity.md) kokoaa näiden tarkat
testit, cursorin suojan ja alkuperäisvertailun. Sen uusi julkinen/
tekninen `WR_FETCH_CURSOR_INVALID`-syy ja `interrupted`-kytkentä
on hyväksytty kohdassa 5. WR_FETCH_LOCAL_ORIGINAL_INVALID ja
incident-sallintalistan rajattu laajennus on hyväksytty kohdassa 4.
Katalogin ja lukijoiden toteutuskytkentä kerätään toteutuksessa.

**Tarkennusehdotus 17.11.2026. Ei turvallisuushyväksyntää tai toteutusta.**
Tämä koonti yhdistää olemassa olevat suojausvaatimukset niiden
toteutusvastuisiin ja tulevaan näyttöön. Se ei korvaa
[EKYn turvallisuusperiaatteita](../security-principles.md),
[pilvisopimusta](cloud-relay.md), [App Check -suunnitelmaa](app-check.md)
tai [desktopin luottamusrajaa](../local-runtime-trust-and-authorization-plan.md).

Firebase ID-token todentaa käyttäjän istunnon. Androidin App Check
täydentää sitä sovellus- tai laiteympäristön todisteella.
[Desktopin ensiversio](app-check.md#desktopin-hyväksytty-ensiversio)
on hyväksytty ilman omaa laitetodistetta tai toimiston lukureitin App Checkiä. Paikallinen runtime-session
todentaa eri rajaa, mainin ja loopback-backendin välistä liikennettä.
Mikään näistä ei yksin anna raporttioikeutta eikä tee raporttitekstistä
luotettua. App Check ei estä kaikkea väärinkäyttöä.
[Firebase App Check](https://firebase.google.com/docs/app-check)

| Riski raporttiketjussa | Suojaus ja omistaja | Tuleva hyväksyntänäyttö |
| --- | --- | --- |
| Toinen käyttäjä tai yritys lukee raportin vaihtamalla tunnisteen | Functions tarkistaa hyväksytyn UID:n, aktiivisen jäsenyyden, yrityksen, toiminnon ja työntekijän oman raportin. Paikallinen backend tarkistaa oman actorin ja työtilan erikseen. | Toisen yrityksen sekä saman yrityksen toisen työntekijän luku estyy, myös sivutuksessa ja uusinnassa. Toimiston pilvikirjoitus estyy. |
| Varastettu tai peruttu istunto jatkaa käyttöä | Yksityinen istuntosovitin, HTTPS, turvallinen token-säilytys, palvelimen aktiivisuustarkistus ja [hyväksytty perumissopimus](cloud-access-and-limits.md#istunnon-elinkaari-ja-virheet). | Peruttu istunto ja poistettu jäsenyys eivät saa uusia raporttioikeuksia; tilin vaihto ei lähetä vanhaa jonoa uudella käyttäjällä. |
| Työntekijä kiertää Androidin App Checkin toimiston reitin kautta | Androidin onRequest-reitit tarkistavat vaaditun App Checkin; toimiston reitti vaatii erikseen toimisto-oikeuden. | Työntekijän oma luku/lähetys ilman App Checkiä estyy, samoin työntekijän kutsu toimiston reittiin. Hyväksytyn toimiston luku toimii ilman App Checkiä, mutta sen kirjoitus estyy. Platform-otsake ei muuta politiikkaa. |
| Raporttiteksti suorittaa koodia tai muuttaa SQL:ää | Functions ja desktop validoivat rakenteen ja rajat; React esittää tekstinä, SQLite käyttää parametreja ja sallittuja lajitteluvalintoja; PDF käsittelee sisältöä tekstinä. | Haitallinen teksti pysyy tekstinä listassa, katselussa, muokkauksessa ja PDF:ssä. Syöte ei muuta kyselyn rakennetta tai yritysrajaa. |
| Renderer käyttää mainia tiedoston, URL:n tai salaisuuden avaamiseen | Main sallii vain nimetyt kyvykkyydet, tarkistaa senderin/framen ja syötteen, sitoo toiminnon runtimeen; backend tarkistaa oikeuden. | Väärä ikkuna/frame, polku, ulkoinen URL ja vanhan työtilan pyyntö torjutaan. Salaisuuksia ei palaudu rendererille. |
| Sama lähetys tai viivästynyt kuittaus sotkee tiedot | Muuttumaton lähetys, pysyvä raporttitunniste, sisältövertailu ja atominen tallennus; desktopissa lisäksi revisiot ja operaatiokuittaus. | Kadonnut vastaus ja rinnakkainen uusinta eivät monista raporttia tai kuittaa uudempaa syötettä; ristiriita säilyttää aiemman sisällön. |
| Suuri syöte tai pyyntötulva kuluttaa muistia ja palvelua | Omistavat adapterit rajaavat tavut, kentät, erät ja ajat; pilvelle määritetään pyyntönopeuden ja skaalauksen rajat. | Liian suuri tai hidas siirto keskeytyy turvallisesti. Rajoitus koskee myös uusintoja ja virhevastauksia; tilapäinen rajoitus säilyttää mobiilijonon. |
| Firestoren suora käyttö ohittaa Functionsin säännöt | Asiakaskäyttö estetään Security Rulesilla; palveluidentiteetille rajataan IAM ja Functions tarkistaa käyttäjäoikeudet. | Suora asiakasluku/-kirjoitus estyy; palvelimen yritysraja todistetaan erikseen oikeassa ympäristössä. |
| Token tai raporttisisältö vuotaa lokista, virheestä tai paketista | Nykyiset turvalliset virhekoodit, sallittujen lokikenttien projektiot, alustan lokiasetusten tarkistus ja paketin/backupin sisältöraja. | Synteettinen salaisuus ja raporttiteksti eivät päädy teknisiin lokeihin, tukipakettiin, virheeseen tai sovelluksen jakelupakettiin. Raporttidata kuuluu vain sovittuun salattuun business-backupiin. |

Tarkan käyttöoikeuden tarkistus tehdään myös kelvollisella tokenilla
tehdyille pyynnöille. UUID:n vaikea arvattavuus, suljettu rekisteröityminen,
CORS, piilotettu painike tai APK:hon upotettu arvo ei korvaa sitä.
Firestore Admin SDK ohittaa asiakaspuolen Security Rules -säännöt:
ne eivät korvaa Functionsin tarkistuksia.
[Firestore-palvelinkirjastojen raja](https://firebase.google.com/docs/firestore/security/get-started)

### Istunnon perumisen tarkennusehdotus

**Tämä perumis- ja pääsysopimus hyväksyttiin kohdassa 2 17.11.2026.**
[Pilven pääsysopimus](cloud-access-and-limits.md) kokoaa säännön
jäsenyys-, työtilasidonta-, virhe- ja käyttörajoihin.
Sen tuleva hyväksyntänäyttö kattaa turvallisen diagnostiikan
kytkennän ja palvelinpuolen mittarit. Suunnitteluhyväksyntä ei ole
sovelluksen turvallisuushyväksyntä.

Firebase Admin SDK:n tavallinen `verifyIdToken` ei oletuksena tarkista
tokenin perumista. **Hyväksytty ensiversion sopimus:** vaadi
perumisen ja Auth-käyttäjän deaktivoinnin tarkistus jokaisessa suojatussa
raporttipyynnössä sekä aktiivisen jäsenyyden luku palvelimen tiedoista
ilman pyyntöjen yli säilyvää oikeusvälimuistia. Jos tarkistusta ei
voida tehdä, pilvioperaatiota ei sallita; mobiilin jono ja paikallinen
raporttidata säilyvät. Pilvivirhekoodit on hyväksytty pääsysopimuksessa;
Androidin uusinnan ja paikallisen jonon [sopimus on hyväksytty kohdassa 3](android-delivery.md).
[ID-tokenin tarkistus](https://firebase.google.com/docs/auth/admin/verify-id-tokens) ·
[Istuntojen peruminen](https://firebase.google.com/docs/auth/admin/manage-sessions)

Peruminen, paikallinen uloskirjautuminen ja jäsenyyden poistaminen
ovat eri toimintoja. Menettelyssä huomioidaan myös jo käynnissä olevat
operaatiot; peruminen ei peru jo hyväksyttyä committia.
Pilvioikeuden poistaminen ei etäpoista Androidiin tai SQLiteen jo
tallennettuja raportteja. Laitteen ja paikallisen aineiston suojaus
noudattaa omaa hyväksyttävää sopimustaan ja EKYn release-porttia.

### Avoimet suojaussopimukset ja katselmointi

- **Desktopin identiteetti ja hyväksytty lukurajaus:** järjestelmäselaimen
  kirjautuminen, Firebase-istunnon muodostus, palautuksen sidonta,
  yksityinen säilytys ja toimiston luku ilman omaa laitetodistetta. Nimeä kokeen OAuth-asiakas, paluukanavan omistaja ja sallitut
  verkkokohteet. Tokenia ei lähetetä rendererin antamaan kohteeseen tai
  seuraamalla tarkistamatonta HTTP-uudelleenohjausta. Väärä tai uusittu
  callback sekä työtilan vaihdon jälkeen saapuva vastaus torjutaan.
  Debug-token tai yhteinen upotettu salaisuus ei ratkaise asiaa.
- **Oikeuden elinkaari ja työtilasidonta:** pilviprojektin, UID:n,
  pilviyrityksen ja paikallisen työtilan vahvistus; peruminen,
  tunnuksenvaihto ja jonojen kohtalo. Paikallinen local-owner ei muutu
  pilvikäyttäjäksi kirjautumisen perusteella.
- **Abuse ja ylläpito:** pyyntönopeuden rajat ja niiden toteutuspaikka,
  myös ennen tunnistusta tuleva kuorma, aikarajat, palveluidentiteetti,
  säilytys/poisto/palautus ja turvallinen hälytys. Usean
  Functions-instanssin rajoitusta ei toteuteta vain prosessin muistissa.
  Skaalauksen `maxInstances` ei ole käyttäjäkohtainen pyyntöraja eikä
  taattu euromääräinen kulukatto.
  [Functionsien skaalauksen hallinta](https://firebase.google.com/docs/functions/manage-functions)

Tavallinen App Check -validointi ei tee tokenista kertakäyttöistä.
Mahdollinen tokenin kuluttava replay-suoja on erillinen päätös, eikä sitä
edellytetä hiljaisesti mobiilin uusintasopimukselta. Raporttitunnisteen
idempotenssi ei rajoita hyökkääjän uusilla tunnisteilla tekemiä lähetyksiä;
myös kelvollisilla tokeneilla tehty pyyntösarja tarvitsee käyttörajan.
[App Checkin erillinen replay-suoja](https://firebase.google.com/docs/app-check/custom-resource-backend#replay_protection_beta)

[Desktopin pilvi-istunnon koe-ehdotus](desktop-cloud-session.md#kokeen-hyväksymisehdot-ja-avoimet-päätökset)
tarkentaa OAuth-/Firebase-ketjun näyttöä. Se todentaa myös
[hyväksytyn desktop-rajauksen](app-check.md#desktopin-hyväksytty-ensiversio).
Suunnittelupäätös ei itsessään ole näyttö toteutuksen turvallisuudesta.

[Turvallisen pilvivastaanoton tarkennus](reception.md#pilvihaun-turvallinen-vastaanottoketju)
kokoaa HTTPS-, vastauskoko-, sisältö- ja tallennusrajan.
Todennetaan myös varmennevirheen ja vieraan redirectin torjunta,
ylisuuri tai katkennut vastaus, väärän työtilan myöhäinen vastaus
sekä haitallisen raporttitekstin turvallinen näyttäminen.
[Hyväksytty salausrajaus](payload-encryption.md#hyväksytty-ensiversion-rajaus)
säilyttää nykyisen JSON-siirtosopimuksen ja palvelimen sisältövalidoinnin.
Päästä päähän -salaus ja sen mahdolliset purkutarkistukset kuuluvat myöhempään vaiheeseen.

[Frontend- ja desktop-ehdotus](frontend-and-desktop.md) sijoittaa
käyttöliittymän ja Electronin tarkistukset nykyisiin omistajiin.
Pelkkä sender-tarkistus ei suojaa jo sallitun rendererin XSS:ltä.
Electronin turvallisuusasetukset ja rajatut kyvykkyydet todennetaan
paketoidusta sovelluksesta.
[Electronin turvallisuusohje](https://www.electronjs.org/docs/latest/tutorial/security)

Turvallisuustestit ja rajatut koodikatselmukset tehdään jokaisessa
toteutuspalassa. Omistajan suunnittelema lopun Codex Security -tarkastus
on erillinen katselmus; sitä ei ole ajettu tässä suunnittelussa.
Sen tulos ei yksin todista pilviasetuksia, oikean APK:n App Checkiä,
paketoitua desktopia tai palautettavuutta. Havaintojen korjaukset
todennetaan kohdennetusti. Uusien riippuvuuksien määrä pidetään pienenä,
mutta käytettyjen riippuvuuksien päivitys- ja tarkistusvastuu säilyy.
