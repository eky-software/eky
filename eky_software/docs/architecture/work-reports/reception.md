# Työraporttien vastaanotto desktopiin

**Suunnittelupala 16.11.2026.** Paikallinen
[tietomalli ja moduulijako](local-data-and-module.md) on hyväksytty.
Myös seuraavat käyttöpäätökset on hyväksytty:

- **Ensiversion haku pysähtyy ensimmäiseen virheelliseen tai ristiriitaiseen
  raporttiin, ja jo pysyvästi tallentuneet raportit säilyvät.**
- **Jokainen manuaalinen hakukierros alkaa alusta.** Raportit haetaan
  rajattuina sivuina ja aiemmat tuonnit tunnistetaan toistoiksi.
  Pysyvää ”tähän asti vastaanotettu” -kursoria ei ylläpidetä.

Myös hakuvastauksen, sivutuksen ja virhepalautteen perusmalli on
hyväksytty [hakusopimuksen suunnitelmassa](read-api.md).
[Validointi- ja kokorajat](validation-and-limits.md) on hyväksytty.
[Pilvihaun eheyssopimus](cloud-read-integrity.md) määrittää hyväksytyn v1-kuoren, kursorin suojauksen, lukurajat ja rakenteellisen alkuperäisvertailun. [Paikallisen haun sopimus](local-fetch-contract.md) määrittää käynnistyksen, tilakyselyn ja keskeytyksen. Hakurajojen mitoitus todennetaan pilotissa.
Tämä dokumentti ei ole toteutettu API tai testitulos. Sovelluskoodia ei vielä tehdä.

## Ensiversion hakumalli

Hyväksytty malli on toimiston käynnistämä **Hae raportit**, joka käy sivuittain
läpi kaikki pilvessä yhä säilytetyt ja toimistolle sallitut raportit.
Jokainen uusi hakukierros aloittaa alusta. Jo tallentuneet alkuperäiset
tunnistetaan toistoiksi; niitä ei kopioida uusiksi raporteiksi.

Tämä sopii suunniteltuun pieneen raporttimäärään ja jättää pysyvän
jatkamiskohdan ylläpidon pois ensiversiosta. Pilvestä tehdään kuitenkin
enemmän lukuja kuin vain uusia raportteja hakevassa mallissa.
Yhden raportin ja pilvisivun [määrä- ja tavurajat](validation-and-limits.md)
on hyväksytty. Myös koko kierroksen [raporttimäärä-, pyyntö- ja aikarajat](read-api.md#hyväksytyt-haun-aika--ja-määrärajat)
on hyväksytty 17.11.2026. Mitoitus arvioidaan ennen pilottia todellista
aineistomäärää vasten.
Rajan täyttyessä haku keskeytyy näkyvästi; sitä ei ilmoiteta valmiiksi.

Samassa aktiivisessa työtilassa on yksi hakukierros kerrallaan.
Uusi painallus ei käynnistä rinnakkaista tuontia. Aktiivisen operaation
tila on saatava selville, jos käyttöliittymä menettää vastauksen.

### Sivutus ja hakukierroksen rajaus

- Hyväksytty järjestys on nouseva `(cloudReceivedAt, reportId)`.
  Vastaanottoaika on palvelimen alkuperäinen muuttumaton tieto;
  raporttitunniste erottaa samalla ajanhetkellä saapuneet raportit.
- Sivutus perustuu tähän avainpariin. Kursori on vain tämän hakukierroksen
  jatkotieto ja sidotaan lähdeympäristöön, pilviyritykseen ja kyselyyn.
  Muoto, HMAC-varmennus, hakijasidonta ja voimassaolo määräytyvät [kursorisopimuksesta](cloud-read-integrity.md#kursorin-eheys-sidonta-ja-elinkaari).
- Seuraava sivu käsitellään vasta nykyisen sivun raporttien jälkeen.
  Toistuva tai taaksepäin kulkeva kursori, rikkoutunut järjestys tai muu
  etenemätön vastaus pysäyttää haun. Rajat estävät myös loputtoman sivutuksen.
- Sivujen yli ulottuvaa atomista snapshotia ei luvata.
  Haun aikana saapuva raportti voidaan saada vasta seuraavalla kierroksella.
  Mahdollinen kiinteä yläraja tarvitsee erikseen määritellyn ja todennetun
  palvelinsopimuksen; aikaleima yksin ei todista vakaata näkyvyysrajaa.
- Tekninen siirtojärjestys ei muuta käyttäjän hyväksymiä
  [listan lajitteluja](module-and-desktop.md#listan-suodatus-ja-version-näyttäminen).

Hakukierros ei tallenna pysyvää ”tähän asti vastaanotettu” -kursoria.
Onnistuminen tarkoittaa, että kyseinen rajattu kierros pääsi palvelimen
sivutuksen loppuun. Se ei lupaa kaikkien pilvitietojen samanaikaista
tilannekuvaa. Säilytysajan vuoksi jo poistunutta raporttia ei voi palauttaa
tällä haulla; toimiston tiedot turvataan paikallisella varmuuskopiolla.

## Ennen paikallista kirjoitusta

Backend vahvistaa pilven toimisto-oikeuden, lähdeympäristön sekä aktiivisen
paikallisen yritystyötilan ja pilviyrityksen sidonnan. Tietoja ei kohdisteta
työtilaan pelkän vastauksessa olevan yritystunnisteen perusteella.

Vastauksen yhteinen rakenne, koko ja yritysraja tarkistetaan ennen raporttien
käsittelyä. Sen jälkeen raportit käsitellään järjestyksessä:
siirtoversio, kentät, rajat, lähetyksen vähimmäistiedot ja varmennetut
lähdetiedot tarkistetaan ennen muunnosta ja tallennusta.
Tuntemattomia tai virheellisiä kenttiä ei saa hävittää hiljaisesti
kenttiä poimivassa mapperissa. Tuntemattomien kenttien säännön omistaa
siirtoversio. Keskeneräisen toimistotyöversion kevyempi validointi
ei kelpaa alkuperäisen tuonnin tarkistukseksi.

Verkkohaku tapahtuu paikallisen transaktion ulkopuolella.
Juuri ennen jokaista lyhyttä kirjoitustransaktiota tarkistetaan sama
aktiivinen työtila, elinkaari ja paikallinen kirjoitusvaltuus.
Palautus, työtilan vaihto tai havaittu pilvioikeuden menetys mitätöi
keskeneräisen kierroksen. Vanhalla kierroksella ei kirjoiteta uuteen
työtilaan eikä näytetä sen palautetta uuden työtilan tuloksena.

Backendin yksityinen vastaanottokytkentä vertaa nykyisen kannan yritystä ja
lineagea vahvistettuun työtilaan. Nykyiseltä paikalliselta toimijalta
vaaditaan sekä `viewWorkReports` että `fetchWorkReports` ennen toimiston
käyttöoikeuden tarkistusta ja uudelleen ennen kirjoitusta. Paikallinen
oikeusmuutos mitätöi vanhan haun myös silloin, kun oikeus myönnetään uudelleen.
Toimiston käyttöoikeuden on vastattava
aktiivista UID:tä sekä sidonnan pilviympäristöä, Firebase-projektia ja
pilviyritystä. Jokaisen raportin kirjoitus käyttää paikallisen
ylläpitotilan kirjoitusikkunaa. Uusi sidontarevisio tai istunto mitätöi
aiemmin aloitetun haun myös samassa paikallisessa runtimessa.

## Pilvihaun turvallinen vastaanottoketju

**Tarkennusehdotus 17.11.2026.** Desktopin Google/Firebase-istunto ja
toimiston luku ilman omaa laitetodistetta on
[hyväksytty](app-check.md#desktopin-hyväksytty-ensiversio).
Alla oleva ketju yhdistää vastaanoton tarkistukset niiden suoritusjärjestykseen;
adapterit toteuttavat [hyväksytyt operaatiotilat](local-fetch-contract.md).
Haun aika- ja määrärajat sekä jäljempänä kuvattu pysäytysraja on hyväksytty.

1. **Käynnistä oikeassa työtilassa.** Paikallinen käyttötapaus vahvistaa
   actorin oikeuden, aktiivisen työtilan ja sen ennalta vahvistetun
   pilviyrityssidonnan. Renderer ei anna pilvi-URL:ia, tokenia tai
   kohdeyritystä. Yksi ajokohtainen operaatio omistaa hakukierroksen.
2. **Hae rajatusta palvelusta.** Pilviadapteri saa istunnon yksityisen
   auth-portin kautta ja kutsuu vain hyväksyttyä HTTPS-reittiä.
   TLS-varmennetta tarkistetaan normaalisti; virhettä ei ohiteta eikä
   yhteyttä alenneta HTTP:ksi. Tuntematonta redirectiä ei seurata.
   Raporttihaulle ei avata internetiin tai lähiverkkoon kuuntelevaa reittiä.
   Kirjautumisen erillinen loopback-paluu on
   [istuntosuunnitelman](desktop-cloud-session.md) rajaama.
3. **Rajaa vastaus ennen tuontia.** Sovella
   [hakusopimuksen](read-api.md#pyyntö-ja-luottamusraja) status-, sisältötyyppi-
   ja no-store-sääntöjä. Laske todella vastaanotetut tavut jo lukemisen
   aikana, älä luota vain Content-Lengthiin.
   Vastauksen [1 MiB:n sivuraja](validation-and-limits.md#raportin-ja-siirron-yhteinen-kokoraja) sekä [v1:n jäsennys- ja pakkaussopimus](cloud-read-integrity.md#vastauskuori-aikaleima-ja-turvallinen-jäsentäminen) koskevat vastaanottoa. Sivuyrityksen ja kierroksen aikarajat pätevät koko ketjuun.
4. **Tarkista sivu ja raportit.** Koko rajatun sivun pitää olla kelvollista
   UTF-8-JSONia ennen raporttikohtaisia kirjoituksia. Tarkista yhteinen
   vastausversio, lähde ja yritys ensin, sitten raportit järjestyksessä
   nykyisen sisältö-, järjestys- ja vertailusopimuksen mukaan.
   HTTPS tai onnistunut kirjautuminen ei tee saadusta sisällöstä luotettua.
5. **Tallenna rajatusti.** Vahvista työtilan elinkaari ja kirjoitusvaltuus
   uudelleen ennen jokaista raporttitransaktiota. Säilytä alkuperäinen ja
   toimiston muutokset hyväksytyn toistosäännön mukaan. Väärä sisältö,
   katkos tai oikeuden menetys ei aiheuta osittaista raporttia.
6. **Näytä vain varmistettu tulos.** Renderer saa paikallisen operaation
   turvallisen tilan ja validoidun raportin, ei raakaa HTTP-vastausta.
   Raporttiteksti ei käynnistä HTML:ää, JavaScriptiä, komentoja tai
   automaattisia URL-avauksia. PDF käyttää samoja sisältörajoja.
   Uusien määrä kasvaa vasta vahvistetusta tuonnista; virhe ei muutu
   onnistuneeksi tyhjäksi hauksi.

Epäluotettua sisältöä ei kirjoiteta teknisiin lokeihin tai virheselitteisiin.
[Diagnostiikan ja testauksen omistaja](quality-and-testing.md) säilyy samana.
[Mahdollinen päästä päähän -salaus](payload-encryption.md) lisäisi
purku- ja eheystarkistuksen ennen raportin jäsentämistä. Se ei poistaisi
sisältövalidointia, työtilarajaa tai turvallista esittämistä.
Hyväksytyssä ensiversiossa käytetään HTTPS:ää ja Firestoren
oletussalausta; päästä päähän -salaus jää myöhemmäksi.

## Saman raportin uudelleenhaku

Toiston tunnistus käyttää pysyvää raporttitunnistetta yhdessä luotetun
lähde- ja yrityssidonnan kanssa. Uusintakin validoidaan ja valtuutetaan.
Jo tunnettu tunniste ei anna ohittaa sisältö- tai oikeustarkistuksia.

Vertailukohde on **tallennettu alkuperäinen**, ei toimiston työversio.
Pysyvään vertailuaineistoon kuuluvat

- lähdeympäristön ja pilviyrityksen
- raporttitunnisteen ja tuetun siirtoversion
- palvelimen varmentaman alkuperäisen lähettäjätunnisteen
- työntekijän alkuperäisen raporttisisällön
- palvelimen ensimmäisen vastaanottoajan.

Myös pysyvän lähdetiedon muutos on poikkeama. Vaihtuva hakuaika,
istuntotoken tai käyttäjän nykyinen näyttönimi ei kuulu alkuperäisen
vertailuun. [Hyväksytty vertailusopimus](cloud-read-integrity.md#järjestys-ja-alkuperäisen-vertailu)
nimeää tarkat pysyvät lähdetiedot, rakenteellisen vertailun,
mikrosekuntiajan ja paikallisen alkuperäisen validoinnin.
Hakuvastauksen `responseVersion` ei ole raportin sisältöversio eikä
kuulu alkuperäisvertailuun.

JSON-objektin avainten järjestys tai JSON-rakenteen välilyönnit eivät
yksin tee ristiriitaa. Käyttäjän tekstin välilyönnit ja rivinvaihdot
ovat sisältöä. Taulukkojärjestystä, puuttuvaa arvoa, `null`-arvoa,
tyhjää tekstiä tai numeroita ei mielivaltaisesti muunneta samoiksi.
Vertailu tehdään siirtoversion määrittelemällä tavalla.
Mahdollinen vertailutiiviste ei yksin todista lähettäjän aitoutta.

| Vastaanotettu raportti | Paikallinen tulos |
| --- | --- |
| Uusi ja kelvollinen | Alkuperäinen, johdetut listatiedot, ensimmäinen paikallinen tuontiaika, Käsittelemätön-alkutila ja mahdollinen pakollinen import-audit tallennetaan yhtenä transaktiona. |
| Sama tunniste ja sama alkuperäinen sekä pysyvät lähdetiedot | Todetaan jo vastaanotetuksi. Ei uutta listariviä eikä muutosta alkuperäiseen, työversioon, toimiston lisätietoihin, käsittelytilaan, niiden revisioihin tai ensimmäiseen tuontiaikaan. |
| Sama tunniste mutta eri alkuperäinen tai pysyvä lähdetieto | Ristiriita: kyseistä raporttia ei korvata, ja haku pysähtyy. |
| Tuntematon siirtoversio tai virheellinen raportti | Kyseistä raporttia ei tallenneta osittain, ja haku pysähtyy. |

Pelkän tuonnin vuoksi ei luoda toimiston sisältötyöversiota tai
lisätietokopiota. Saman raportin toisto ei palauta käsiteltyä raporttia
käsittelemättömäksi. Tietokannan yksilöivyys ja transaktio varmistavat
toistoneston myös mahdollisessa yhtäaikaisessa paikallisessa yrityksessä;
tarkka avain ja repository-sopimus täsmennetään skeeman yhteydessä.

## Ristiriitaan tai virheeseen pysähtyminen

**Hyväksytty ensiversion käytös:** haku pysähtyy ensimmäiseen havaittuun
virheelliseen tai ristiriitaiseen raporttiin. Jo valmistuneet
raporttitransaktiot säilyvät. Estävää raporttia ei muuteta,
ja sen jälkeisiä raportteja ei käsitellä tällä kierroksella.
Jos yhteinen vastaus tai yritysraja on virheellinen, sivun raporttien
tuontia ei aloiteta.

Ei automaattista yhdistämistä, uudemman aikaleiman suosimista,
uuden tunnisteen keksimistä tai paikallisen alkuperäisen korvausta.
Myöskään ehjää pilviraporttia ei käytetä vioittuneen paikallisen
alkuperäissnapshotin hiljaiseen korjaamiseen.

Käyttäjälle kerrotaan:

- montako uutta raporttia on varmasti tallentunut ja montako todettu jo vastaanotetuiksi
- että haku keskeytyi ja muita raportteja voi olla vielä hakematta
- mikä raportti estää jatkamisen, jos sen tunniste voidaan turvallisesti näyttää oikeassa työtilassa
- että aiemmat alkuperäiset ja toimiston muutokset säilyvät.

Esimerkkipalaute: ”5 uutta raporttia tallennettu. Haku pysähtyi raportin
sisältöristiriitaan. Aiemmat tiedot säilyivät; muita raportteja voi olla
vielä hakematta.” Nollan uuden raportin keskeytystä ei kuvata onnistuneeksi
”ei uusia raportteja” -tulokseksi.

Väärän yrityksen sisältöä ei näytetä virheen selitteessä.
Teknisiin lokeihin ei kirjoiteta raportin raakasisältöä, osoitetta,
toimiston muistiinpanoja tai tokeneita.
[Hakusopimuksen suunnitelma](read-api.md#virheet-ja-käyttäjän-seuraava-toimi)
tarkentaa hyväksytyt virheluokat ja käyttöliittymän toiminnan.
Turvalliset tunnisteet ja mahdollinen audit sovitaan yhteisten [virhe-](../error-handling-principles.md) ja
[turvallisuusohjeiden](../security-principles.md) mukaan.

### Pysäytyksen käytännön seuraus

Sama pysyvä ongelma pysäyttää seuraavankin haun. Yksi aiempi virheellinen
raportti voi näin estää myöhempien tuonnin. Toimiston paikallinen
sisältökorjaus ei korjaa pilvialkuperäisen ristiriitaa.

Ennen pilottia tarvitaan rajattu selvitys- ja korjausmenettely:
miten toimisto ilmoittaa esteestä turvallisesti ja miten valtuutettu
ylläpito selvittää, onko syy pilviaineistossa, sopimusversiossa,
yrityssidonnassa vai paikallisessa tiedossa.
Tarkkaa hallintamenettelyä ei vielä päätetä tässä palassa.
Se ei saa perustua hiljaiseen alkuperäisen ylikirjoittamiseen.
Desktopiin ei lisätä pilvikirjoitusoikeutta tämän vuoksi.

Raportin ohittaminen ja erillinen säilyvä ongelmalista eivät kuulu
hyväksyttyyn ensiversion toimintatapaan.

## Kesken jäänyt haku ja epäselvä tallennustulos

Jokainen raportti on oma paikallinen transaktionsa.
Verkkovirhe, aikakatkaisu tai sovelluksen sulkeminen ei kumoa jo
valmistuneita raportteja. Keskeneräinen raporttitransaktio joko valmistuu
kokonaan tai peruuntuu; raportin osia ei jätetä irrallisiksi.

Hyväksytyn mallin mukainen uusi manuaalinen yritys alkaa alusta:

1. Lue ja validoi raportit sivuittain.
2. Tunnista aiemmin tallentuneet alkuperäiset samoiksi.
3. Tallenna puuttuvat kelvolliset raportit.
4. Pysähdy taas, jos virhe ei ole poistunut.

Jos paikallinen kirjoitus onnistui mutta sen vastaus katosi,
aikakatkaisusta ei päätellä kirjoituksen epäonnistuneen.
Ensin selvitetään saman operaation tila, jos se on yhä käynnissä.
Uudelleenkäynnistyksen jälkeen tallennus voidaan tarkistaa oikeasta
työtilasta raporttitunnisteen, alkuperäisen ja lähdetietojen perusteella.
Löytyvä vastaava raportti on käytettävissä, mutta siitä ei yksin päätellä,
että juuri keskeytynyt kierros loi sen.
Epäselvää määrää ei esitetä varmana uutena onnistumisena.

Haun peruminen estää seuraavat kirjoitukset, kun peruminen tulee voimaan;
se ei peru jo valmistuneita transaktioita. Jos viimeisen kirjoituksen
tulos on vielä epäselvä, se selvitetään ennen lopullista palautetta.
Tallennusvirhe, paikallisen alkuperäisen eheysvirhe, oikeuden menetys,
työtilan vaihto ja rikkoutunut sivutus pysäyttävät koko kierroksen.

Desktop ei lähetä pilveen vastaanottokuittausta, käsittelytilaa tai
korjattua raporttia. Raportti jää haettavaksi sovitun säilytysajan.
Uudelleenhaku varmuuskopion palautuksen jälkeen voi palauttaa puuttuvan
pilvialkuperäisen, mutta ei palautuspisteen jälkeen tehtyjä toimiston
muutoksia.

### Perumisen ja aikarajan tarkennus

**Hyväksytty 17.11.2026.** Peruminen ja hakubudjetin täyttyminen
käyttävät samaa omistettua pysäytyspolkua eri syykoodeilla.
Rajaa sovelletaan myös uloskirjautumisessa, työtilan vaihdossa ja
palautuksen valmistelussa nykyisen runtime-sopimuksen kautta.

- Kun pysäytys tulee voimaan, ei aloiteta seuraavaa sivupyyntöä,
  tokenin uusintakutsua tai uutta raporttitransaktiota.
  Käynnissä oleva verkko-odotus keskeytetään paikallisesti, jos mahdollista.
  Pilvessä jo alkanutta lukua ei väitetä peruutetuksi.
- Myöhäinen verkkovastaus ei enää käynnistä kirjoitusta tai muuta
  toisen työtilan käyttöliittymää. Jo ennen pysäytystä aloitetun
  raporttitransaktion commit tai rollback selvitetään samasta omistavasta
  runtimesta; lopputulosta ei päätellä HTTP- tai UI-aikakatkaisusta.
- Käyttöliittymä voi näyttää **Keskeytetään hakua…** tai
  **Haun tallennustulosta selvitetään** ennen päätetilaa.
  Lopullinen syy ja määrät julkaistaan vasta tuloksen varmistuttua.
  Voimaan tullut keskeytys ei muutu onnistumiseksi myöhäisen commit-
  kuittauksen vuoksi; kuittaus tarkentaa vain varmistettua määrää.
  Jo päätetyn onnistumisen jälkeen saapunut peruminen ei muuta lopputilaa.
  Haun määräajan päättyminen ei valtuuta sulkemaan tietokantaa
  kesken omistetun kirjoituksen.
- Samassa työtilassa ei aloiteta uutta hakua ennen vanhan operaation
  hallittua päättymistä tai nykyisen runtime-recovery-menettelyn
  selvitystä. Jo tallentuneet alkuperäiset ja toimiston muutokset säilyvät.
- Uusi käyttäjän käynnistämä kierros aloittaa alusta.
  Näkymän piilottamisen käytös, tilakysely ja lopputuloksen säilytys
  on [hyväksytty erikseen 17.11.2026](local-api.md#hyväksytty-tilakysely-ja-näkymän-elinkaari).
  Myös [operaatiovastaukset ja virhekoodit](local-fetch-contract.md) on hyväksytty.
  Myös [samanaikaisen tallennusvirheen palaute ja lisävirhekenttä](fetch-finalization.md)
  on hyväksytty. [Käynnistysluvan mekanismi](fetch-start-admission.md) on hyväksytty.

[Paikallinen hakuoperaatio](local-api.md#pilvihaku-paikallisena-operaationa)
omistaa käynnistys-, tila- ja perumisrajapinnan.
[Hyväksytty uusintamalli](read-api.md#virheet-ja-käyttäjän-seuraava-toimi)
erottaa verkko-/palveluvirheen, istunnon uusinnan ja paikallisen
epäselvän tallennustuloksen.

## Ennen toteutusta täsmennettävä sopimus

Alusta alkava haku, [v1-kuori ja virhepalaute](read-api.md), [kursori ja alkuperäisvertailu](cloud-read-integrity.md), [työtilasidonta](cloud-access-and-limits.md#desktopin-yrityssidonta) sekä [palautuksen eheystarkistukset](desktop-storage-and-recovery.md) on hyväksytty. Toteutuksessa kytketään käynnistyslupa, tilan kysely, keskeytys, epäselvän tallennustuloksen selvitys ja audit omistavaan runtimeen. Pilotissa tarkistetaan haun mitoitus ja sovitaan ylläpidon menettely pysäyttävälle raportille.

## Myöhempi todentaminen

Toteutuksen hyväksyntä suunnitellaan ainakin seuraaville tilanteille:

- Ensituonti, paikallinen avaus ja uudelleenkäynnistys.
- Uusintahaku sen jälkeen, kun toimisto on muokannut sisältöä, lisätietoja ja käsittelytilaa; kaikki nämä sekä niiden revisiot säilyvät.
- Avainten järjestyksen vaihtuminen JSONissa verrattuna oikeaan sisältö- tai pysyvän lähdetiedon muutokseen.
- Virheellinen raportti sivun keskellä: aiemmat tuonnit säilyvät, myöhempiä ei tuoda, palaute ei väitä koko hakua valmiiksi.
- Keskeytys ennen transaktiota, transaktion aikana ja commitin jälkeen ennen käyttöliittymän vastausta.
- Uusinta katkon tai uudelleenkäynnistyksen jälkeen sekä pysyvän ristiriidan toistuminen.
- Väärä yritys, poistunut oikeus, tuntematon versio, viallinen paikallinen alkuperäinen ja etenemätön sivutus.
- Työtilan vaihto tai palautus kesken haun sekä vanhan tuloksen eristäminen uudesta työtilasta.
- Rajojen täyttyminen ja haun aikana saapuvan raportin löytyminen myöhemmällä kierroksella.
- Varmuuskopiosta palautus ja uusintahaku; paikallisten muokkausten palautus vain varmuuskopiosta.

Nämä ovat tulevan näytön vaatimuksia, eivät ajettuja testejä.
[Keskustelusimulaatio](README.md#koko-ketjun-katselmus) käy saman polun läpi suunnitelmatasolla.
