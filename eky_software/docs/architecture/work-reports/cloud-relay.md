# Työraporttien pilvivälitys

[ADR-0013](../../decisions/ADR-0013-work-reports-cloud-relay.md) kirjaa,
miksi työraporttien välitykseen valittiin Firebase Auth, HTTPS-funktiot ja Firestore.
Tallennusrakenteen ja siirtosopimuksen yksityiskohdat tarkentuvat
toteutussuunnittelussa.
[Kokonaisuuden eteneminen](README.md).

[Paikallisen oikeuskokeen ajo-ohje ja rajaus](../../../apps/work-report-relay/README.md) kuvaavat 24.11.2026 emulaattoreilla todennetun osan. Koe käyttää tässä dokumentissa määriteltyä kolmen päivän raporttia ja erillistä viestiraporttia.

## Ajotapa ja tallennus

Ensimmäisessä pilvivälityskokeessa käytetään **Firebase Authia ja
Cloud Functions for Firebase -palvelun 2. sukupolven HTTPS-funktioita
(`onRequest`)**.
Android ja desktop käyttävät samaa EKYn HTTPS-sopimusta. Palvelin
varmistaa Firebase ID -tokenin erillisessä auth-sovittimessa ja ohjaa
pyynnön EKYn käyttötapaukseen. Pilvivälitys toteutetaan suoraan näissä
funktioissa. Google ylläpitää palvelininfrastruktuurin. EKYn oma
funktioissa ajettava koodi tarkistaa oikeudet, validoi raportit ja
ohjaa niiden tallennuksen sekä haun.

Tätä toimitusta varten ei perusteta erikseen ylläpidettävää
pilvipalvelinta tai Cloud Run / Hono -API-palvelua. Alla oleva
sovellusjuuri on funktioiden lähdekoodin ja julkaisun rajaus.
Desktopin nykyinen paikallinen backend hoitaa edelleen SQLite-tuonnin
ja paikalliset käyttötapaukset. Valinta koskee rajattua työraporttien
välitystä; koko ERP:n myöhempi pilviruntime arvioidaan erikseen.
[Firebase HTTP -funktiot](https://firebase.google.com/docs/functions/http-events) ·
[EKY:n pilviruntime, ADR-0004](../../decisions/ADR-0004-local-backend-runtime.md)

### Firebase-projektin perustaminen

Noudata käyttöönotossa ja myöhemmässä ylläpidossa [pilviasetusten muutoslupaa](../../../AGENTS.md#pilviasetusten-muutoslupa).

Omistaja perustaa työraporteille oman Firebase-projektin. Tarkista ensin
ylläpitäjät ja heidän oikeutensa, Blaze-suunnitelmaan liitettävä laskutustili sekä budjettihälytyksen
vastaanottaja. Valitse Firestoren sijainti ja suunniteltu Functions-alue
ennen tietokannan luontia. Firestoren sijainti lukitaan luonnissa.
[Firestoren sijainnit](https://firebase.google.com/docs/firestore/locations) ·
[Firebase-laskutuksen seuranta](https://firebase.google.com/docs/projects/billing/avoid-surprise-bills)

Luo Firestore Standard (Native mode) tuotantotilan säännöillä. Tarkista,
että säännöt estävät kaiken suoran asiakasluvun ja -kirjoituksen.
Rajaa palvelinpuolen pääsy erikseen IAM-oikeuksilla. Määritä Authin
[suljettu rekisteröityminen](#suljettu-rekisteröityminen) ennen kuin
avaat Google-kirjautumisen pilottitileille. Kirjaa tarkistusten tulokset
paikalliseen ylläpito-ohjeeseen `.eky-local/work-reports/README.md`.
[Firestoren aloitustila](https://firebase.google.com/docs/firestore/quickstart) ·
[Firebasen turvallisuusohje](https://firebase.google.com/support/guides/security-checklist)

### Ennen Firebase-osuuden toteutusta

Google-kirjautuminen, työntekijän ja toimiston oikeudet, HTTPS-funktiot, Firestore Standard, raportin JSON ja [pilotin yksi vastaanottava yritys](cloud-access-and-limits.md#pilotin-vastaanottava-yritys) on sovittu. Seuraavat rajaukset ohjaavat kokeita. Paikallisen toteutuksen ja testien nykytila löytyy [emulaattorikokeen ohjeesta](../../../apps/work-report-relay/README.md).

1. **Omistajan hyväksyntä rajatulle identiteettitoteutukselle.** Kokoa [identiteettivaiheen](../../product/user-roles.md#pysyvä-readiness-gate) toteutusrajaukseen kahden testitilin hyväksyntä, yritysjäsenyys, oikeuden poisto, istunnon peruminen ja ylläpidon vastuut. Kohdan 2 toimintamalli on jo hyväksytty. Emulaattorikoe käyttää synteettisiä identiteettejä. Pilottitilien käyttöönotto dokumentoidaan paikalliseen ylläpito-ohjeeseen.
2. **Ensimmäisen emulaattorikokeen sisältö ja riippuvuudet.** Ensimmäinen koe käyttää paikallista Auth–Functions–Firestore-ketjua synteettisellä aineistolla. Kuvaa yrityskohtaiset dokumentit, avaimet, tarvittavat hakuindeksit ja kirjoitustransaktio. Hyväksymisnäyttöön kuuluvat raportin lähetys, kadonneen kuittauksen uusinta, työntekijän oma luku, toimiston yritysrajattu haku sekä väärän yrityksen ja toimiston kirjoituksen estot. Kokeile [pakollisen lukumerkinnän häiriö](quality-and-testing.md#ensimmäisen-kylppäriraportin-lokitarkistus) samalla raportilla. Nimeä tarvittavat SDK:t ja työkalut versioineen. Jokainen uusi riippuvuus hyväksytään [riippuvuusohjeen](../dependency-policy.md) mukaan ennen lisäämistä.

Emulaattorissa työntekijän lähetystä ja toimiston hakua voi käyttää
testiasiakkailla. Varsinaisen Android-sovelluksen ja desktopin moduulin
valmistuminen ei ole kokeen edellytys. Desktopin [yritysvalinta ilman
aktiivista työtilaa](cloud-access-and-limits.md#desktopin-yrityssidonta) todennetaan
desktopin 0.3.2-pohjaisen vastaanoton yhteydessä.

Ennen pilottikäyttöä vahvistetaan yritys ja työtila, tilien hallinta ja palautus, palveluidentiteetin oikeudet, säilytyksen ja palautuksen asetukset sekä häiriötilanteen vastuuhenkilö. Oikeassa testiympäristössä todennetaan suljettu Google-kirjautuminen, allekirjoitetun APK:n App Check ja desktopin pilvi-istunto. [Pilven pääsysopimus](cloud-access-and-limits.md) ja [toteutusjärjestys](README.md#ehdotettu-etenemisjärjestys)

### Pilvikokeen rakenne-ehdotus

Kokeile Node.js:ssä ajettavaa TypeScriptiä omassa
`apps/work-report-relay/`-sovelluksessa. Pidä `onRequest`-handlerit
ohuina. Ne tarkistavat HTTP-pyynnön, kytkevät tunnistuksen ja kutsuvat
Work Reportsin käyttötapausta. Pilven sovittimet omistavat Firebase
Admin SDK:n, Firestoren ja palveluidentiteetin asetukset.

| Ehdotettu sijainti `apps/work-report-relay/src/`-kansiossa | Vastuu |
| --- | --- |
| `http/` | `onRequest`, pyyntöjen validointi ja turvalliset vastaukset. |
| `application/` | Raportin vastaanotto ja valtuutetut haut. |
| `infrastructure/firebase/` | Tunnistus, jäsenyyden luku ja Firestore-tallennus omien porttiensa kautta. |
| `composition/` | Käyttötapausten, sovittimien ja runtime-asetusten kytkentä. |

Yhteinen raporttimalli ja validointi voidaan sijoittaa olemassa
oleviin domain- ja validation-paketteihin, jos pilven ja desktopin
säännöt ovat samat. Android ja TypeScript todennetaan yhteisillä
versionoiduilla JSON-esimerkeillä.

Suojaa internetissä tavoitettava rajapinta palvelimella Firebase
ID-tokenilla. Tuotantopyynnöt kulkevat HTTPS:llä. Työntekijä saa
lähettää ja lukea omia raporttejaan, toimisto saa lukea oman yrityksensä
raportteja. Suorat Firestore-kutsut asiakassovelluksista estetään.
Android tarvitsee tässä mallissa Auth SDK:n ja HTTPS-asiakkaan.
[Firebase ID-tokenin validointi](https://firebase.google.com/docs/auth/admin/verify-id-tokens)

## Työraporttien tietovarasto

Työraporttien pilvivälitykseen on valittu **Cloud Firestore Standard
(Native mode)**. Rajaus koskee työntekijän lähettämien raporttien
pysyvää tallennusta, omien raporttien lukua ja toimiston hakua.
PostgreSQL ja kahden toimistokoneen yritysdatan synkronointi
käsitellään myöhemmin erillisenä kokonaisuutena
[ADR-0006:n PostgreSQL-linjan](../../decisions/ADR-0006-local-database-and-query-layer.md)
mukaisesti.

### Arvioidut tallennusvaihtoehdot

| Vaihtoehto | Soveltuvuus |
| --- | --- |
| Cloud Firestore Standard (Native mode) | Raportti sopii dokumentiksi. Indeksoiduilla hauilla toimisto voi hakea oman yrityksen raportit ja työntekijä omansa. Transaktio voi kirjata raportin ja pilveen vastaanoton tiedot yhdessä. Yhdistelmähakujen indeksit ja säilytys suunnitellaan kokeessa. |
| Firebase Realtime Database | Yksi JSON-puu sopii hyvin nopeasti muuttuvaan tilaan, kuten laitteiden läsnäolotietoon. Yritys-, tekijä- ja tilarajatut raporttihaut vaativat enemmän käyttötarkoitukseen muotoiltuja hakupolkuja. |
| Firebase SQL Connect tai Cloud SQL | SQL Connect tarjoaa määritellyt GraphQL-operaatiot hallinnoidun Cloud SQL for PostgreSQL:n päälle. Vaihtoehtona on Cloud SQL suoraan palvelimen PostgreSQL-adapterin takana. Relaatiomalli sopii liittyviin yritys-, jäsenyys- ja raporttitietoihin. Arvioi skeema, migraatiot, operaatiosopimus, varmistukset ja kustannukset. |
| Yksityinen Cloud Storage | Versionoiduille JSON-raporttipaketeille tai myöhemmille liitteille sopiva objektivarasto. Raporttien haku, jäsenyys, pilveen vastaanotto ja toistonesto tarvitsevat oman tilasopimuksensa. |

Firestorea käyttää vain Work Reportsin palvelinpuolen tallennusadapteri
moduulin repository-portin takana. Palvelin rajaa haut oikeaan yritykseen
ja tarvittaessa tekijään. Transaktiolla voidaan estää kaksoistallennus.
Palvelinkirjastot käyttävät IAM-oikeuksia ja ohittavat asiakkaiden
Security Rules -säännöt, joten EKYn palvelin tarkistaa käyttöoikeudet.
[Firestore ja Realtime Database](https://firebase.google.com/docs/database/rtdb-vs-firestore) ·
[Firestore Standard](https://firebase.google.com/docs/firestore/editions) ·
[Firestore-transaktiot](https://firebase.google.com/docs/firestore/manage-data/transactions) ·
[Firestore ja palvelinpuolen IAM](https://firebase.google.com/docs/firestore/security/get-started)

[Firebase SQL Connect](https://firebase.google.com/docs/sql-connect) ·
[Cloud Storage -kirjoitusehdot](https://docs.cloud.google.com/storage/docs/request-preconditions)

Ensimmäisen kokeen tallennusmalli kattaa tekstimuotoisen kohdetiedon ja
raportin välityksen. Säilytä pysyvä raporttitunniste ja rajattu
tallennussopimus [myöhempää kohdelistaa ja kuittikuvia](module-and-desktop.md#myöhempi-kohdelista-ja-kuittikuvat)
varten.

Käytä Work Reportsin domain- ja application-sääntöjä yhteisesti sekä
paikallisessa että pilviruntimessa. Päätä toteutussopimuksessa funktioiden
ja niiden riippuvuuksien sijainti. Koosta niihin raportin käyttötapaukset
ja tarvittavat identiteetti-, tallennus- ja auditointiadapterit.

## Identiteetti ja yritysraja

[Hyväksytty kohdan 2 pääsysopimus](cloud-access-and-limits.md) kokoaa
jäsenyyden elinkaaren, työtilasidonnan ja palvelun käyttörajat.
[Kohdassa 3 hyväksytty sopimus](android-delivery.md) tarkentaa Androidin jonon,
odotetun yrityksen tarkistuksen ja pilvikuittauksen.
365 vuorokauden raporttisäilytys ja toistonestomerkintä on
[hyväksytty](cloud-retention.md).

### Sovittu kirjautuminen ja pilvioikeudet

Projektin omistaja hyväksyi 16.11.2026 ensimmäisen version
kirjautumistavaksi **Google-kirjautumisen Firebase Authenticationin
kautta** sekä **laitteella säilyvän Firebase-istunnon**.
Tämä korvaa aiemman sähköposti- ja salasanakirjautumisen valinnan.
Sama kirjautumistapa koskee Androidia ja desktopin pilviyhteyttä.
Työntekijän ja toimiston oikeudet säilyvät alla olevan rajauksen mukaisina.

| Toimija | Oikeudet työraporttien pilvivälityksessä |
| --- | --- |
| Työntekijä | Lähettää oman raportin omaan yritykseensä ja lukee omat lähetetyt raporttinsa. Lähetettyä raporttia ei muokata. |
| Toimisto | Hakee ja lukee oman yrityksensä raportit. Raporttien pilvikirjoitusta, muokkausta tai vastaanottokuittausta ei sallita ensimmäisessä toimituksessa. |

Firebase Auth omistaa tunnistamisen ja tokenien myöntämisen.
EKY käyttää sen kirjautumis-, uusimis- ja perumisrajapintoja eikä
ylläpidä omaa salasanakantaa. Sovellusten auth-sovittimet vastaavat
kirjautumisen kytkennästä ja tokenien turvallisesta käsittelystä.
Pilvibackend käyttää Firebase-tokenin tarkistusta ja valvoo EKYn
yritys-, toiminto- ja raporttikohtaisia oikeuksia. Pelkkä onnistunut
Firebase-kirjautuminen ei anna raporttioikeuksia.
[Firebase Authentication](https://firebase.google.com/docs/auth) ·
[Istuntojen hallinta](https://firebase.google.com/docs/auth/admin/manage-sessions)

### Suljettu rekisteröityminen

**Hyväksytty 16.11.2026.** Ensimmäisessä versiossa rekisteröityminen
on suljettu. Pilottiin hyväksytään aluksi kaksi henkilökohtaista
Google-tiliä, työntekijä ja toimisto. Käyttäjä ei voi itse luoda
uutta EKYn Firebase Auth -tiliä. Hyväksytyn Google-identiteetin
liittäminen tehdään ylläpitäjän hallitsemalla menettelyllä.

Firebase Authenticationin Settings / User actions -kohdasta estetään
käyttäjän oma tilin luonti (Enable create / sign-up). Pelkkä
rekisteröitymisen esto ei poista ennestään luotuja käyttäjiä: ennen
käyttöönottoa tarkistetaan olemassa olevat tilit ja sallitut
kirjautumismenetelmät. Google-tilien ennakkoliittäminen ja suljetun
asetuksen toimivuus todennetaan kokeessa ennen oikeaa käyttöä.
[Firebase Authin käyttäjien itsepalveluasetukset](https://firebase.google.com/docs/auth/users#user_self-service)

Cloud Functions tarkistaa jokaisessa raporttipyynnössä Firebase
ID-tokenin, hyväksytyn UID:n, aktiivisen yritysjäsenyyden ja oikeuden
pyydettyyn toimintoon. Työntekijän haut rajataan lisäksi hänen omiin
raportteihinsa. Oikeuksia ei päätellä sähköpostiosoitteesta tai
asiakkaan ilmoittamasta roolista. Jos muu Auth-tili päätyisi projektiin,
se ei saa raporttioikeuksia ilman erillistä hyväksyttyä jäsenyyttä.
Suljettu rekisteröityminen ja Functionsin oikeustarkistus toteutetaan
molemmat. Firebase myöntää ja uusii istunnon tokenit normaalisti;
käyttäjille ei jaeta käsin tehtyjä pysyviä pääsytokeneita.

Kaksi käyttäjää on pilotin lähtötilanne, ei koodiin rakennettava
enimmäismäärä. Oikeudet pidetään palvelimen hallitsemana jäsenyystietona,
jotta uuden hyväksytyn UID:n, yrityksen ja oikeusjoukon lisääminen ei
vaadi mobiili- tai desktop-julkaisua. Jäsenyyden ja aktiivisuuden
tallennus Firestoreen on hyväksytty kohdan 2 suunnitelmassa. Määrittele rajattu
ylläpitomenettely käyttäjän vahvistamiseen, lisäämiseen, poistamiseen ja
muutosten auditointiin. Toimiston raporttilukuoikeus ei itsessään anna
käyttäjähallintaoikeutta. Uusi käyttäjä lisätään tällä menettelyllä
rekisteröitymisen pysyessä suljettuna.

Käyttöönoton näyttöön kuuluvat hyväksyttyjen tilien kirjautuminen ja
istunnon uusiminen, hyväksymättömän tilin rekisteröitymisyrityksen esto
myös suoraan Auth-rajapinnassa sekä Functionsin jäsenyys-, yritys- ja
toimintorajojen estot. Pelkkä rekisteröitymispainikkeen puuttuminen ei
todista suljettua rekisteröitymistä. Käyttöoikeuden poistamisen ja
istunnon perumisen elinkaari on sovittu [pääsysopimuksessa](cloud-access-and-limits.md).
Androidin paikallinen näkyvyys ja jonon pysäytys ovat osa
[kohdassa 3 hyväksyttyä sopimusta](android-delivery.md).

### Laitteella säilyvä istunto

Sovittu käyttökokemus on, että ensimmäisen verkkokirjautumisen jälkeen
istunto säilyy sovelluksen sulkemisen ja tavallisen verkkokatkon yli.
Auth-sovitin uusii lyhytikäisen Firebase ID-tokenin tarvittaessa.
Istunnon vahvistettu peruminen tai pysyvä kelvottomuus vaatii uuden
kirjautumisen. Tilapäinen verkko- tai token-palvelun häiriö säilyttää
suojatun istunnon ja siirtää uusimisen myöhempään yritykseen.
Verkon palautuminen ei itsessään anna oikeuksia uudelle
tilille, eikä laitteelle lisätty Google-tili korvaa EKYn kirjautumista.

Android käyttää Firebase Authin istuntoa sovittimen kautta.
[Desktopin istuntosovitin](desktop-cloud-session.md)
suojaa pysyvän tunnisteen nykyisen paikallisen salaisuussuojauksen
mukaisesti. ID- ja refresh-tokenit sekä Google-kirjautumisen tunnisteet
pidetään lokien ja siirrettävän business-varmuuskopion ulkopuolella.
Sido istunto ja odottavat operaatiot alkuperäiseen käyttäjään ja
yritykseen. Uloskirjautumisen, tilin vaihdon, perumisen, laitteen
katoamisen ja varmuuskopiosta palautuksen tarkat menettelyt kuuluvat
vielä hyväksyttävään
[identiteettivaiheen sopimukseen](../../product/user-roles.md#pysyvä-readiness-gate).

### Jäsenyys, työtilasidonta ja avoimet elinkaarivalinnat

Kirjautuva käyttäjä, yritysjäsenyys ja raporttiin liittyvä työntekijä
ovat erillisiä käsitteitä. Pilvibackend varmistaa istunnon, aktiivisen
jäsenyyden, oikeuden toimintoon ja tarvittaessa raportin tekijän
jokaisessa pyynnössä.
Vahvistettu yritys ja käyttäjä tulevat backendin kontekstista.
Työntekijä lähettää omaan yritykseensä ja lukee omia raporttejaan.
Toimiston pilvioikeus rajataan oman yrityksen raporttien hakuun ja
lukuun. Palvelin torjuu toimiston tunnuksella tehdyt kirjoituspyynnöt.
Toimiston pilvitilin ja paikallisen työtilan yhdistää [ylläpidon vahvistama sidonta](cloud-access-and-limits.md#desktopin-yrityssidonta).
Paikallinen `local-owner` säilyy paikallisen runtimen identiteettinä.

Toteutuspala konkretisoi [hyväksytyn pääsysopimuksen](cloud-access-and-limits.md) tilien perustamista, jäsenyyden poistoa, istunnon perumista, laitteen katoamista ja auditointia varten. Rajaa palveluidentiteetin käyttöoikeudet ja
säilytä salaisuudet niiden omistavassa palvelussa. Sovita pilven alue,
[hyväksytty säilytysmalli](cloud-retention.md), poistaminen ja palautus
yrityksen tarpeeseen. Pilvipyynnöissä
vaaditaan HTTPS. [Hyväksytty salausrajaus](payload-encryption.md#hyväksytty-ensiversion-rajaus)
on HTTPS ja Firestoren oletussalaus. Päästä päähän -salaus jätetään
myöhemmäksi. Raporttisisältö validoidaan Functionsissa nykyisen
JSON-siirtosopimuksen mukaan.

Lue [identiteettivaiheen portti](../../product/user-roles.md#pysyvä-readiness-gate),
[runtimen luottamusrajat](../local-runtime-trust-and-authorization-plan.md)
ja [turvallisuusperiaatteet](../security-principles.md).

## App Check ja muut suojausrajat

[App Check -suunnitelma](app-check.md) määrittää Androidin APK-jakelun
lähtökohdan, Androidin onRequest-tarkistuksen ja
[desktopin hyväksytyn ensiversion](app-check.md#desktopin-hyväksytty-ensiversio).
Desktopissa säilyvät Google-kirjautuminen ja pysyvä istunto; oma
laitetodiste siirtyy myöhemmäksi. Toimiston lukureitti ei vaadi
App Checkiä, mutta Auth-, yritys- ja raporttioikeustarkistukset säilyvät.
App Check täydentää Androidin Firebase Authia ja EKYn käyttöoikeuksia.
[Turvallisuusrajojen koonti](quality-and-testing.md#turvallisuusrajat-ja-niiden-todentaminen)
yhdistää tarkistukset tulevaan näyttöön.
[Pilvisivutuksen ja vastaanoton tarkennus](cloud-read-integrity.md)
tarkentaa kursoriotsakkeen, eheysvarmenteen, avainkierron,
alkuperäisvertailun ja epäluotetun sisällön SQL-/UI-/PDF-rajat. [Hyväksytty pääsysopimus](cloud-access-and-limits.md#jokaisen-pilvipyynnön-tarkistus) edellyttää istunnon perumisen ja käyttäjän deaktivoinnin tarkistamista jokaisessa suojatussa raporttipyynnössä.

Toteutussopimuksessa täsmennetään lisäksi nykyisten
[turvallisuusperiaatteiden](../security-principles.md) mukaisesti:

- Suorat asiakassovellusten Firestore-luku- ja kirjoitusoikeudet
  suljetaan. Funktioiden palveluidentiteetille annetaan vain tarvittavat
  IAM-oikeudet, ja käyttäjän oikeudet tarkistetaan funktioissa.
- HTTP-metodit, skeemaversiot, pyyntöjen koko, tekstipituudet,
  sivutuksen enimmäismäärä, aikarajat ja pyyntönopeuden rajoitus
  määritetään. CORS tai App Check ei korvaa näitä.
- Sama raportti käsitellään turvallisesti uudelleen, ja muuttunut
  sisältö samalla tunnisteella hylätään. Pelkkä App Check -tokenin
  kelpoisuustarkistus ei ole raportin toistonesto.
- Käyttöoikeuksien muutosten audit, rajatut tekniset tapahtumat,
  säilytys ja häiriöstä palautuminen suunnitellaan. Tokenit ja
  raporttien raakasisältö eivät kuulu teknisiin lokeihin.
- Ennen käyttöönottoa arvioidaan laskutusmalli, käyttömäärät ja
  kustannukset sekä asetetaan tarkoituksenmukaiset skaalausrajat ja
  kuluseuranta. Pelkkä budjettihälytys ei ole automaattinen kulukatto.
  [Cloud Billing -budjetit](https://docs.cloud.google.com/billing/docs/how-to/budgets)

## Ensimmäinen siirtosopimus

Android lähettää raportin **versionoituna JSON-viestinä** EKYn
HTTPS-rajapintaan. Palvelin validoi raportin ja tallentaa sen kentät
Firestore-dokumentiksi. Desktop hakee raportin samasta rajapinnasta
JSONina, validoi sen ja tallentaa tiedot paikallisen työtilan omaan
SQLite-tietomalliin. Siirrettävä yksikkö on koko
[työraportti](module-and-desktop.md#ensimmäisen-raportin-sisältö),
mukaan lukien eri päivien kirjaukset ja mahdollinen viesti toimistolle.
Sovella siirtosopimuksessa [hyväksyttyjä tekstikenttien ja raportin kokorajoja](validation-and-limits.md). Palvelin
tarkistaa [lähetyksen vähimmäistiedot](module-and-desktop.md#lähetyksen-vähimmäistiedot)
ennen tallennusta.

Desktopin [vastaanottosuunnitelma](reception.md) omistaa paikallisen
uusintahaun, sisältövertailun ja keskeytyksen käsittelyn. Ensiversion
hyväksytty toimintatapa pysäyttää haun ensimmäiseen virheelliseen tai
ristiriitaiseen raporttiin ja säilyttää jo vahvistetut paikalliset tuonnit.
Myös jokaisen manuaalisen haun aloitus alusta ilman pysyvää kursoria
on hyväksytty. [Hakuvastauksen ja sivutuksen suunnitelma](read-api.md)
omistaa hyväksytyn lukurajapinnan perusmallin ja sen tekniset tarkennukset.
[Kenttä-, tunti-, määrä-, rivi- ja kokorajat](validation-and-limits.md) on hyväksytty.
[Diagnostiikan ja testauksen suunnitelma](quality-and-testing.md) koskee
myös pilvifunktioiden toteutuspaloja.
Tämä ei muuta Androidin lähetyksen toistonestoa tai lisää desktopin pilvikuittausta.

- Ehdotetut operaatiot ovat `POST /v1/work-reports`,
  `GET /v1/me/work-reports` ja `GET /v1/office/work-reports`.
  Kukin operaatio tarkistaa oman oikeutensa. Rajaa vastaukset ja haku
  sivuittain. Käytä haussa pysyvää järjestystä vastaanottoajan ja
  raporttitunnisteen mukaan.
- Tarkista palvelimella tuettu skeemaversio, tyypit, sisältö ja
  kokorajat. Määritä kokeen virhekoodit tilapäiselle virheelle,
  kirjautumistarpeelle, estolle, virheelliselle raportille ja
  sisältöristiriidalle. Raporttisisältö ja tokenit pidetään
  teknisten lokien ulkopuolella.
- Säilytä sama pysyvä raporttitunniste Androidissa, pilvessä ja
  desktopissa. Tunniste toimii myöhemmin laskutuksen lähdeviitteenä.
  [Hyväksytty toistonestoavain](cloud-retention.md) on yritys ja raporttitunniste. Saman yrityksen ja
  valtuutetun lähettäjän saman tunnisteen ja sisällön uusinta palauttaa
  aiemman tuloksen. Eri sisältö samalla tunnisteella hylätään
  ristiriitana. Tallennettu tekijä tarkistetaan myös uusinnassa.
  [Kohdassa 3 hyväksytty siirtosopimus](android-delivery.md#yhteinen-v1-siirtosopimus)
  täsmentää vertailtavan sisällön skeemaversiota vasten. Ratkaise rinnakkaiset
  tallennukset Firestore-transaktiossa. Säilytä vastaanotettu
  raporttisisältö muuttumattomana. Testaa rinnakkaiset lähetykset ja
  valtuutus myös uusinnassa.
- Kuittaa Androidille pilven vastaanotto pysyvän kirjoituksen jälkeen.
  Toimisto käynnistää raporttihaun desktopissa ja tuontitila tallennetaan
  työtilaan paikallisesti. Raportti on haettavissa sovitun säilytysajan,
  myös vanhan varmuuskopion palautuksen jälkeen. Sovi raportin ja
  toistonestotiedon säilytysaika sekä valtuutetun uudelleenhaun ehdot
  [hyväksytyn säilytysmallin](cloud-retention.md) mukaan.
- Erota teknisissä tapahtumissa hyväksytty siirto, hylkäyksen syy ja
  uusintaa odottava työ. Määrittele turvalliset tilat käyttäjälle ja
  auditoinnin omistaja. Käytä teknisessä näytössä synteettistä sisältöä.

Ensimmäisen kokeen hyväksyntään kuuluvat kadonnut pilvikuittaus pysyvän
tallennuksen jälkeen, saman raportin rinnakkaiset uusinnat, muuttunut
sisältö samalla tunnisteella ja saman raportin valtuutettu uudelleenhaku.
Todista myös toisen yrityksen ja saman yrityksen
toisen työntekijän raporttien estetty luku, toimiston tunnuksella tehdyn
pilvikirjoituksen esto sekä kesken jonotuksen peruttu lähetysoikeus.
Aloita Firebase Local Emulator Suitessa synteettisillä raporteilla ja
erillisillä testitoimijoilla. Testaa sekä monipäiväinen raportti että
pelkkä viesti, ja torju tyhjä lähetys. Ennen pilvipilottia todenna
oikeassa ympäristössä myös IAM, istunnon peruminen, hakuindeksit,
säilytys sekä pyynnön ja käytön rajat. Kirjautumistapa on sovittu.
Istuntojen pilvielinkaari ja käyttörajat on hyväksytty kohdassa 2.
Tarkista alue ja kuluseuranta [projektia perustettaessa](#firebase-projektin-perustaminen).
[Firebase Local Emulator Suite](https://firebase.google.com/docs/emulator-suite) ·
[Local-cloud-periaatteet](../local-cloud-sync.md)

### JSON-esimerkki monipäiväisestä raportista

Esimerkki käyttää hyväksyttyä sadasosamuotoa ja
[laskutukseen tarkistettua määräkarttaa](module-and-desktop.md#raportin-ja-laskun-yhteiset-tiedot).
Vanha workMinutes/quantity-merkkijonoluonnos ei ole tuettu vaihtoehtoinen v1.
[Hyväksytty tekijänimi](android.md#oma-nimi-profiili-ja-raportin-tekijänimi)
on mukana tämän suunnitellun v1:n vapaaehtoisena authorName-kenttänä.

Synteettinen lähetysesimerkki sisältää kolme työpäivää, tarvikerivit
ja viestin toimistolle. Kohteella on myös valinnainen taloyhtiötieto.
[Lähetyksen vähimmäistiedot](module-and-desktop.md#lähetyksen-vähimmäistiedot)
sallivat myös raportin, jossa sisältönä on pelkkä viesti toimistolle.

```json
{
  "schemaVersion": 1,
  "reportId": "2b6eaa52-7b44-4ee1-9af9-1dbdbce5ac1d",
  "authorName": "Esimerkkitekijä",
  "title": "Kylppärityö Esimerkkikuja 12 A 1",
  "site": {
    "name": "Asunto A 1, kylpyhuone",
    "address": "Esimerkkikuja 12 A 1",
    "organizationName": "Asunto Oy Mallipiha"
  },
  "entries": [
    {
      "workDate": "2026-01-12",
      "description": "Pohjatyöt ja lattian tasoitus",
      "workHoursHundredths": 400,
      "materials": [
        { "name": "Tasoitelaasti", "quantityHundredths": 500, "unit": "kg" },
        { "name": "Suojamuovi", "quantityHundredths": 300, "unit": "m" }
      ]
    },
    {
      "workDate": "2026-01-13",
      "description": "Vedeneristys",
      "workHoursHundredths": 800,
      "materials": [
        { "name": "Vedeneriste", "quantityHundredths": 450, "unit": "l" },
        { "name": "Suojamuovi", "quantityHundredths": 200, "unit": "m" }
      ]
    },
    {
      "workDate": "2026-01-14",
      "description": "Laatoitus",
      "workHoursHundredths": 800,
      "materials": [
        { "name": "Kiinnityslaasti", "quantityHundredths": 1000, "unit": "kg" }
      ]
    }
  ],
  "officeMessage": "Asiakas toimitti laatat itse.\nSovittiin, että ylimääräiset laatat jätetään asiakkaalle."
}
```

Android ja desktop laskevat yhteenvedon kirjauksista. Tässä kertyy
20 h työaikaa ja suojamuovia yhteensä 5 m. [Pilvikuittauksen](android-delivery.md#pilvitallennus-ja-kuittaus) aika on palvelimen ensimmäisen pysyvän tallennuksen aika. [Pilvihaku](read-api.md#synteettinen-esimerkki) ja [desktopin alkuperäisen katselu](local-read-contract.md#alkuperäisen-erillinen-katselu) säilyttävät saman sisällön ja ajan myös uusinnassa.

## Myöhempi desktopin kuittaus

Jos toimiston vastaanoton pitää myöhemmin näkyä Androidissa, määrittele
kuittaukselle oma käyttöoikeus ja rajattu API-toiminto. Desktop kuittaa
vasta pysyvän paikallisen tallennuksen jälkeen. Pilvi varmistaa
vastaanottajan oikeuden kyseiseen raporttiin ja kirjaa kuittauksen
vain toimitustietoon. Saman kuittauksen uusinta palauttaa saman
tuloksen. Raportin sisältö, säilytysaika ja uudelleenhaku määräytyvät
omien sopimustensa mukaan.
