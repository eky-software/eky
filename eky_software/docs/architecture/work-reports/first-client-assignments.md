# WR-01 · Ensimmäiset toimeksiannot desktopille ja Androidille

**Aloitus hyväksytty 25.11.2026.** Desktop aloittaa paikallisesta vastaanotosta ja Android
verkottomasta luonnoksesta. Molemmat käyttävät [suunnitelmaan kirjattua lähtörevisiota](README.md).
Kummallekin chatille annetaan tunnus `WR-01`, oma alla nimetty vaihe ja sama täysi Git-revisio.
Koordinoija katselmoi integraation ja vastaa yhteisestä Firebase- ja raporttisopimuksesta.

## Desktopin toteutustilanne

WR-01:n paikallisessa toteutuksessa ovat migraatio 040, SQLite-tuonti ja
sen uusinnan tunnistus, rajatut listaus- ja avauslukijat, palautuksen
sisältövalidointi sekä desktopin ja käyttöliittymän lukukytkentöjen osat.
Synteettinen lähde on vain testeissä. Toimitus ei vielä avaa
tuotannon pilvihakua, muokkausta tai PDF-toimintoja.

Lukuoikeuden myöntö ja oikea lista → restart → avaus -näyttö ovat
erillisiä portteja. Migraatio- ja palautusvalidoinnin paikalliset
kohdetestit sekä Windowsin lyhytpolkufixture eivät korvaa
paketoitua Windows-palautusta. Paketoidun WR-palautuksen ja
vanhan laskuprofiilin palautuksen tulokset kirjataan erikseen.

## Molemmille toteuttajille

1. **Lue ohjeet ennen muutoksia.** Aloita [Git-juuren AGENTS.md:stä](../../../../AGENTS.md),
   [sovelluksen AGENTS.md:stä](../../../AGENTS.md) ja [Työraporttien lukureitistä](README.md#lukureitti-ja-vastuut).
   Lue oman alueesi ohjeet, muutospolun mahdollinen AGENTS.md sekä paikalliset
   `.eky-local/local-toolchain-runbook.md` ja `.eky-local/work-reports/README.md`.
   Jos paikallinen ohje puuttuu työpuusta, pyydä koordinoijalta sen sijainti.
2. **Vahvista lähtöpohja omassa työpuussa.** Vertaa ennen työtä `git rev-parse HEAD` -tulosta
   aloitusviestin täyteen SHA:han. Pohjassa ovat 0.3.2, paikallisesti testattu rele
   (`18b85f8c`), [kolmen päivän kylppäriraportti](../../../apps/work-report-relay/test/fixtures/bathroom.json)
   ja [pelkän viestin raportti](../../../apps/work-report-relay/test/fixtures/message.json).
   Jos revisio puuttuu tai poikkeaa, sovi oikea työpuu koordinoijan kanssa.
3. **Organisoi oma työsi.** Saat käyttää agentteja harkintasi mukaan toteutukseen, testaukseen ja
   riippumattomaan katselmukseen. Rajaa niiden kirjoitusalueet ja tarkista tulos itse.
   Hyväksytyn aloituksen jälkeen etene itsenäisesti rajauksessa, korjaa viat ja aja ensin
   pienin muutoksen todentava testi. Noudata [työnkulun](../../ai/workflow.md) ja
   [testauksen](../../ai/testing-rules.md) laajempia portteja niiden omassa vaiheessa.
4. **Rajaa kokeen liikenne paikalliseen ympäristöön.** Käytä synteettistä aineistoa ja
   koordinoijan osoittamaa paikallista testiprojektia. Asiakassovellusten pilvireitti kulkee
   hyväksyttyjen Functions-rajapintojen kautta. Rajaa testisovittimet testiympäristöön.
   Työntekijän verkkokutsu edellyttää sovittuja Auth- ja App Check -tarkistuksia.
   Desktopin toimistorooli saa lukea vahvistetun yrityksen raportteja. Rendereri ei saa
   pilvitokeneita. Kumpikaan asiakas ei käytä Firestorea suoraan. Varmista myös
   [lokien ja diagnostiikan tietosuoja](quality-and-testing.md#kenttien-tietosuoja).
   Tekniseen lokiin kirjataan turvallinen vaihe ja syykoodi. Raporttisisältö, käyttäjä- ja
   yritystunnisteet sekä tokenit jätetään pois.
5. **Tuo kysymykset tähän suunnitteluchattiin.** Kerro mihin käyttötapaukseen kysymys vaikuttaa,
   mitä jo selvitit ja mitä ehdotat. Koordinoija ratkaisee nykyisestä sopimuksesta löytyvät
   asiat ja kokoaa omistajalle päätöstä vaativat kohdat. Jos suora viesti ei kulje,
   jätä avoin kysymys omaan toteutuskeskusteluusi. Koordinoija poimii sen sieltä. Tuo sopimus- ja
   oikeusmuutokset sekä [uudet riippuvuudet](../dependency-policy.md) päätettäviksi ennen
   niiden toteutusta. Oikean Firebase- tai Google Cloud -projektin asetusmuutokseen
   pyydetään omistajalta lupa juuri kyseiseen muutokseen. Jatka sillä välin riippumatonta,
   hyväksyttyyn pakettiin kuuluvaa työtä.

## EKY-chat · Desktopin vastaanotto

**Tehtävä WR-01 / desktop.** Toteuta Työraportit-moduulin ensimmäinen paikallinen käyttöpolku
EKYn nykyisessä desktop-chatissa. Omistat backendin `workReports`-moduulin, sen SQLite-sovittimen
ja tämän polun tarvitsemat paikallisen API-clientin, web-näkymän ja desktopin kytkennät.
Sovita yhteisen migraation, navigaation tai palautuksen muutos koordinoijan kanssa.
Lue [ADR-0014](../../decisions/ADR-0014-desktop-work-reports-module.md),
[vastaanotto](reception.md), [SQLite ja palautus](desktop-storage-and-recovery.md) sekä
[käyttöliittymän rakenne](frontend-and-desktop.md).

- Aloita synteettisellä hakuvastauksella lukusovittimen rajalla. Vie se tavallisen
  vastaanoton kautta vahvistetun yritystyötilan SQLiteen. Validoi vastaus ennen kirjoitusta
  ja suojaa SQL-kyselyt sidotuilla parametreilla. Sama sisältö tunnistuu uusinnaksi.
  Samalla tunnisteella saatu ristiriitainen sisältö pysäyttää haun ja säilyttää alkuperäisen.
- **Vastaanottajan vahvistus paikallisessa kokeessa (hyväksytty 25.11.2026).**
  Vain erillinen E2E-käynnistys saa antaa backendin sisäiselle tarkistukselle ennalta
  vahvistetun synteettisen työtilan A. Sekä listaus että avaus käyttävät normaalia
  paikallista istuntoa ja lukuoikeutta. Backend tarkistaa aktiivisen työtilan vasten
  vahvistusta myös uudelleenkäynnistyksen jälkeen. Kun käyttäjä vaihtaa yritykseen B,
  sen listaus ja avaus estyvät ennen raporttikyselyä. Tuotantokäynnistys estää luvun
  myös valmiiksi raportteja sisältävästä kannasta, kunnes
  [ylläpitäjän pysyvä yrityssidonta](cloud-access-and-limits.md#desktopin-yrityssidonta)
  on käytössä. E2E-vahvistinta ei voi ottaa käyttöön tuotantopaketissa.
- Avaa **Työraportit** EKYn sivuvalikosta. Listan avaaminen lukee paikallista kantaa.
  Noudata [laskulistan ohjaimia ja sovittua valikkosiivousta](README.md#pilven-jälkeinen-työnjako).
  Tarkista myös yritysvalintanäkymä ilman aktiivista työtilaa ja toisen yrityksen avaus.
- **Valmistumisehto:** toimisto käynnistää EKYn uudelleen ja avaa kylppäriraportin omasta
  raporttilistastaan. Kahdesta tuonnista on täsmälleen yksi muuttumaton alkuperäinen
  oikeassa yrityksessä. Väärään tai puuttuvaan työtilaan ei kirjoiteta mitään.
  Todista sama vastaanotto myös viestiraportilla ja aja SQLite-muutoksen
  [paketoitu palautuskoe](desktop-storage-and-recovery.md#toteutuksen-rinnalla-kerättävä-näyttö).
  Muokkaus ja PDF kuuluvat myöhempiin toimeksiantoihin.

## Android-chat · Luonnoksen jatkaminen

**Tehtävä WR-01 / Android.** Toteuta työntekijän ensimmäinen paikallinen käyttöpolku
uudessa Android-chatissa. Omistat Kotlin-projektin `eky_software/apps/mobile/` ja sen testit.
Lue [ADR-0012](../../decisions/ADR-0012-android-app-project-location.md),
[tabletin näkymäsuunnitelma](android.md#tabletin-näkymäehdotus) sekä
[offline-tallennuksen, identiteetin ja backupin sopimus](android-delivery.md).

- Aloita virtuaalitabletilla. Esitä tarvittavat Gradle-, Compose- ja Room-riippuvuudet
  omistajalle koordinoijan kautta siltä osin kuin niiden hyväksyntä puuttuu.
  Käytä ensimmäisessä kokeessa testissä vahvistettua työntekijä- ja yrityssidontaa.
  Pidä synteettinen tunnistus erillään jaettavan sovelluksen kirjautumisesta.
- Luo luonnos jo verkotta omalla pysyvällä tunnisteellaan. Kirjaa päivät, tunnit, tarvikkeet
  ja viesti lomakkeella ja tallenna muutokset laitteelle automaattisesti. **Tarkista raportti**
  näyttää koko yhteenvedon. Siitä voi palata jatkamaan luonnosta. Tarkista myös, ettei tilin
  tai yrityksen vaihto näytä edellisen sidonnan luonnosta. Noudata sovittua backup- ja laitesiirtorajausta.
- **Valmistumisehto:** työntekijä sulkee sovelluksen verkotta kolmen päivän kirjauksen jälkeen,
  avaa sen uudelleen samalla sidonnalla ja jatkaa samaa luonnosta. Tunniste, 20 tuntia, viisi
  tarvikeriviä ja viesti ovat tallella. Tarkista myös pelkän viestin raportti omalla tunnisteellaan.
  Lähetysjono ja emulaattorin kytkentä todennettiin tämän jälkeen
  [paikallisessa yhteiskokeessa](README.md).

## Kuittaus ja yhteiskoe

Koordinoija tarkistaa työn aikana molempien työpuiden muutokset ja ajetut testit
suhteessa yllä kuvattuun tehtävään. Desktopin välitulos on alkuperäisen raportin
avaaminen paikallisesta listasta uudelleenkäynnistyksen jälkeen. Androidin välitulos
on saman luonnoksen avaaminen verkotta virtuaalitabletilla sovelluksen sulkemisen jälkeen.
Ilmoita rajaukseen vaikuttavasta kysymyksestä heti sen ilmetessä.

Kun desktopin tai Androidin tekijä ilmoittaa palan valmiiksi, koordinoija
katselmoi sen lähdekoodin sovitusta lähtörevisiosta testattuun versioon.
Ota mukaan uudet tiedostot ja paikallinen diff. Jos työ on vielä commitoimatta,
yksilöi testattu sisältö lähdemanifestilla. Vertaa toteutusta alueen AGENTS-ohjeisiin,
moduulin vastuisiin ja hyväksyttyyn sopimukseen. Seuraa muuttunut käyttäjäpolku
käyttöliittymästä tallennukseen asti ja verkkopolulla myös tunnistuksen ja
yritysrajauksen läpi. Tarkista virheistä palautuminen, lokiin päätyvät tiedot
ja se, mitä ajetut testit todella osoittavat.

Koordinoija palauttaa havainnon tekijälle tiedoston, käyttäjävaikutuksen ja
tarvittavan testin kanssa. Tekijä korjaa sen omassa työpuussaan. Koordinoija
katselmoi korjauksen ja tarkistaa testituloksen samalta lähteeltä ennen
valmistumiskuittausta. Yhteistä päätöstä vaativat kysymykset kootaan omistajalle.

Kumpikin palauttaa koordinoijalle yhden lyhyen kuittauksen samalla tunnuksella ja omalla
vaiheellaan. Merkitse **revisio · toimiva käyttäjäpolku · ajettu testi ja tulos · avoin havainto
· seuraava askel**. Mahdollisen tokenikoosteen yhteydessä ilmoitetaan mitatut keskustelut.
Itsenäisen chatin kulutus merkitään mittaamatta jääneeksi, jos mittari ei kattanut sitä.

Kun paikalliset polut sekä lähetys- ja lukusovittimet ovat valmiit, koordinoija vetää
ensimmäisen yhteiskokeen. Käytä samaa kylppäriraporttia Androidista desktopiin asti.
Katkaise kuittauksen toimitus emulaattorin tallennuksen jälkeen. Android uusii saman
lukitun raportin samalla tunnisteella, saa alkuperäisen kuittauksen vastaanottoaikoineen
ja näyttää **Vastaanotettu pilveen** vasta tallennettuaan kuittauksen laitteelle.
Toimisto hakee raportit kahdesti ja avaa yhden alkuperäisen oikeassa työtilassa.
Viestiraportti kulkee samalla sopimuksella omalla tunnisteellaan. Tarkista
[käyttöpolun lokinäyttö](quality-and-testing.md#ensimmäisen-kylppäriraportin-lokitarkistus).
Katselmuksessa todetaan, mikä polku toimi sovelluksissa ja mitä jäi todennettavaksi
oikealla tabletilla, paketoidussa desktopissa tai pilottiympäristössä.

**Koordinoija omistaa yhteiskokeen.** Androidin tekijä valmistelee molempien raporttien
lähetyksen ja desktopin tekijä toimiston hakukomennon. Koordinoija käynnistää
yhdistetyn ajon ja kuittaa tuloksen. Androidin ajuri pitää yhden paikallisen demoemulaattorin
käynnissä toimiston kokeen loppuun ja sulkee omat prosessinsa myös virhetilanteessa.
Molempien päiden vertailussa käytetään Androidissa syntyneitä raporttitunnisteita
ja releen samassa ajossa palauttamia vastaanottoaikoja.

Vahvistetun testiyrityksen työraporttilista on aluksi tyhjä. Ensimmäinen
haku tuo kaksi uutta raporttia. Toinen haku tunnistaa molemmat ja tuo nolla
uutta. Desktopin uudelleenkäynnistyksen jälkeen molempien avattujen
alkuperäisten sisältöä ja vastaanottoaikoja verrataan Androidin lähetysten
tietoihin. Kuittiin kirjataan, mikä vaihe ajettiin käyttöliittymästä
ja mikä sovelluksen testirajapinnasta.
