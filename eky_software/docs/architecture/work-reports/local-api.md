# Desktopin työraporttien paikallinen API

**Käyttötapausjako hyväksytty 16.11.2026. Ei toteutusta.**
Hyväksyntä koskee erillisiä lukuja, kolmea paikallista tallennusta,
tallennustuloksen selvitystä sekä pilvihaun käynnistystä, tilaa ja keskeytystä.
Myös [kenttä- ja kokorajat](validation-and-limits.md) on hyväksytty.
Myös [sisältötallennuksen malli](content-save.md), mukaan lukien atominen
pysyvä vähimmäiskuittaus, on hyväksytty. Lukujen, tallennusten ja haun tarkat sopimukset on linkitetty jäljempänä. Toteutuksessa todennetaan niiden kytkentä aktiiviseen runtimeen. Paikallinen API tarkentaa [hyväksyttyä tietomallia](local-data-and-module.md),
[automaattitallennuksen käyttömallia](module-and-desktop.md#automaattitallennus-ja-poistuminen)
sekä [vastaanottoa](reception.md).

## Vastuu ja nykyinen kuljetus

Paikallinen rajapinta palvelee Työraportit-näkymää. Lista, avaus ja
toimiston muokkaukset toimivat verkotta; vain pilvihaun käynnistäminen ja
jatkaminen tarvitsevat pilviyhteyttä. Paikallinen tallennus ei päivitä pilveä.

Nykyinen paketoidun sovelluksen business-API-kuljetus kulkee:
React → API-client → sovelluksen `eky://app`-protokolla →
Electron mainin rajattu proxy → loopback-backend → Work Reportsin
käyttötapaus → SQLite-adapteri. Feature ei tunne Electronia, Firebasea,
SQL:ää tai tietokannan polkua. Tämä on nykyisen lähdekoodin polku;
erilliset privileged desktop-capabilityt käyttävät omia rajattuja kanaviaan.

Lähdekoodista tarkistettu 16.11.2026:

- [Laskuluonnoksen tallennussessio](../../../apps/web/src/features/invoicing/state/invoiceDraftSaveSession.ts)
  sarjoittaa kirjoituksia ja estää vanhaa vastausta kuittaamasta uutta
  lomakesyötettä. Se ei yksin tarjoa backendin pysyvää version tarkistusta
  tai työraportin kadonneen tallennusvastauksen selvitystä.
- [Desktopin sallintalista ja otsakkeet](../../../apps/desktop/src/main/protocolPolicy.ts)
  vaativat uudet metodi–polkuparit erikseen. Nykyinen proxy ei välitä
  rendererin `If-Match`- tai `Idempotency-Key`-otsakkeita eikä vastauksen
  `ETag`-otsaketta. Ehdotetut version ja operaation tunnisteet kulkevat
  siksi rajatussa JSON-rakenteessa.
- [Nykyinen main-proxy](../../../apps/desktop/src/main/applicationProtocol.ts)
  rajaa pyynnön 1 MiB:iin, mutta yleisen business-vastauksen tavukattoa
  ei ole tässä koodipolussa havaittu. [Yleinen API-client](../../../packages/api-client/src/http.ts)
  lukee JSON-vastauksen ilman omaa tavurajaa. Työraportin vastausrajaa ei
  saa olettaa jo toteutetuksi kummassakaan.
- Nykyinen paikallinen virhevastaus on tavallisesti `{ error: string }`.
  `EkyApiError` säilyttää statuksen ja vastausbodyn; moduulikohtainen
  client validoi onnistuneen datan. Uudet koodit tarvitsevat oman
  suljetun sopimuksensa, eivät koko EKYn virhepaketin uusimista.

Nämä ovat lähdekoodihavaintoja, eivät ajonaikaista näyttöä.
Muiden moduulien tallennusta tai yleistä transporttia ei muuteta tässä
suunnittelutyössä. Toteutus kytketään [0.3.2-lähtöpohjan](README.md#ehdotettu-etenemisjärjestys) paikalliseen rajapintaan.

## Hyväksytty jako käyttötapauksiin

Käyttötapausten erottelu on hyväksytty; taulukon tarkat polut ovat
edelleen ehdotuksia. Polut ovat paikallisia, eivät Firebase Functions -osoitteita.

| Käyttötapaus | Reittiehdotus | Tietoraja |
| --- | --- | --- |
| Paikallisen listan haku | `GET /work-reports` | Rajattu lista valitun ryhmän, haun, lajittelun ja sivun mukaan. |
| Raportin katselu ja muokkauksen lähtötieto | `GET /work-reports/:reportId` | Näkyvä sisältöversio, alkuperäinen työntekijän viesti, erilliset lisätiedot ja tila sekä niiden revisiot. |
| Alkuperäisen katselu | `GET /work-reports/:reportId/original` | Vain muuttumaton alkuperäinen ja katseluun tarvittavat varmennetut lähdetiedot. |
| Sisältötyöversion tallennus | `PUT /work-reports/:reportId/working-copy` | Nimi, kohdetekstit, päiväkirjaukset ja niiden tarvikkeet. |
| Toimiston lisätietojen tallennus | `PUT /work-reports/:reportId/office-notes` | Vain toimiston teksti ja tämän tallennuksen tekniset ehdot. |
| Käsittelymerkinnän asettaminen | `PUT /work-reports/:reportId/handling-state` | Tavoitetila käsittelemätön tai käsitelty; ei sokkona tilaa kääntävää toggle-komentoa. |
| Epäselvän tallennuksen tuloksen selvitys | `GET /work-reports/:reportId/save-results/:mutationId` | Rajattu kuittaustieto; ei uutta kirjoitusta eikä raportin muutoshistoriaa. |
| Pilvihaun valmistelu | `POST /work-report-fetches/start-permit` | Myöntää hyväksytyn lyhytikäisen paikallisen käynnistysluvan; ei vielä pilvihaku. |
| Pilvihaun käynnistys | `POST /work-report-fetches` | Kuluttaa luvan ja rekisteröi paikallisen tuontioperaation, jonka pilviliikenne on vain lukua. |
| Pilvihaun tilan kysely | `GET /work-report-fetches/:operationId` | Käynnissäolo, varmistetut määrät ja turvallinen lopputulos. |
| Pilvihaun keskeytyspyyntö | `POST /work-report-fetches/:operationId/cancel` | Lopettaa jatkamisen hallitusti; ei poista jo tuotuja raportteja. |

Raportin alkuperäiselle ei tarjota päivitysreittiä.
Ensiversion UI ei luo uutta työntekijän alkuperäistä paikallisella POSTilla.
Toimiston muokkaus kohdistuu jo vastaanotettuun samaan raporttiin.
Raportin poisto, työversion palautus alkuperäiseksi, laskuksi muuntaminen
ja pilvikuittaus eivät kuulu tähän ehdotukseen.

## Lista ja avaus

[Hyväksytty lukuvastaussopimus](local-read-contract.md) omistaa listan
ja avauksen DTO-kentät sekä sovituksen nykyiseen laskutuslistan sivutusmalliin.

[Hyväksytty listan hakusopimus](local-list-query.md) tarkentaa parametrit ja
normalisoinnin. Listan parametrit ovat käsittelyryhmä, hakuteksti,
sovittu lajittelu, sivunumero ja sivukoko. Backend hyväksyy vain
[sovitut lajittelut ja sivukoot](module-and-desktop.md#listan-suodatus-ja-version-näyttäminen):
5 / 20 / 50 / 100, oletus 20. Käsittelemättömällä ja käsitellyllä ryhmällä
on oma sivutus. Tekstihaku koskee näkyvän version nimeä,
kohdetta, osoitetta ja valinnaista taloyhtiö-/isännöintitekstiä.

Vastaus sisältää listan tarvitsemat otsikkotiedot, version merkinnän,
käsittelytilan ja rajatun sivutustiedon, esimerkiksi vastaavan ryhmän
osumamäärän. Kaikkien raporttien JSON-sisältöjä, päiväkirjauksia tai
vapaatekstejä ei lueta rendererille listan muodostamiseksi.
Listan osumamäärä ei ole pilvessä odottavien uusien raporttien määrä.
Backend muodostaa sivun ja sen lukumäärät keskenään johdonmukaisesti.
Saman lajitteluavaimen raportit saavat vakaan raporttitunnisteeseen
perustuvan lisäjärjestyksen. Tarkat haku-, lajittelu- ja sivutusparametrit
sekä suomalaisen tekstilajittelun toteutus tarkennetaan ennen koodaamista.

Avauksessa backend palauttaa koko sisältötyöversion, jos se on olemassa,
muuten alkuperäisen sisällön. Tyhjiä työversion kenttiä ei täydennetä
alkuperäisestä. Työntekijän viesti tulee aina alkuperäisestä.
Toimiston lisätiedot ja käsittelytila ovat erillisiä osia.
Avauksen ei tarvitse palauttaa samassa vastauksessa kahta täyttä
raporttisisältöä; alkuperäinen katsotaan omalla lukukutsullaan.

Avauksen neljä tietokokonaisuutta luetaan keskenään johdonmukaisesta
paikallisesta tilasta. Puuttuva työversio on normaali vaihtoehto;
vioittunut työversio ei oikeuta hiljaiseen alkuperäisfallbackiin.
Pelkkä avaus tai ensimmäisen muokkauksen aloittaminen ei kirjoita kantaan.

## Kolme erillistä tallennusta

Jokainen tallennus lähettää vain oman tietokokonaisuutensa.
Sisältötyöversio ehdotetaan tallennettavaksi yhtenä kokonaisuutena
otsikkoineen ja riveineen; rajattu raporttikoko tekee tämän ensiversiossa
selkeäksi. Yksittäisille tarvikeriveille ei vielä tarvita erillisiä
CRUD-reittejä.

- Sisältö ei saa kirjoittaa työntekijän viestiä, toimiston lisätietoja,
  käsittelytilaa, alkuperäistä lähdettä tai vastaanottoaikoja.
- Lisätietojen tallennus ei luo sisältötyöversiota. Tyhjentäminen tallentaa
  tyhjän tekstin uutena muutoksena, ei palauta revisiota koskaan muokkaamattomaksi.
- Käsittelytilan muutos ei tallenna lomaketta, muuta pilveä tai todista
  laskutusta. Muuttumattoman tavoitetilan asettaminen on no-op.

Kaikki kolme käyttävät [hyväksyttyjä kenttärajoja](validation-and-limits.md).
Sisältö käyttää hyväksyttyjä keskeneräisen työversion vähimmäisehtoja,
ei alkuperäisen lähetysvaatimusta. Tuntemattomat tai kielletyt
kirjoituskentät hylätään; niitä ei vain poisteta mapperissa.
Muutos, uusi revisio ja sovittu business-audit tallentuvat yhdessä.
Sama sisältö ei luo tarpeetonta työversiota, revisiota tai muutos-auditia.

### Revision tarkistus

Tallennuskuoren ehdotetut kentät ovat `expectedRevision`,
`mutationId` ja käyttötapauksen oma sisältö.
Backend tarkistaa ja vaihtaa revision atomisesti.
Sisältötyöversiolla, lisätiedoilla ja käsittelytilalla on omat revisiontunnisteensa.

Puuttuvan työversion tai koskaan kirjoittamattoman lisätiedon
lähtörevision ehdotus on `null`. Käsittelytila syntyy jo ensituonnissa.
Revisio ei palaudu `null`-arvoon lisätietoja tyhjennettäessä.
[Lisätietojen ja käsittelymerkinnän hyväksytty sopimus](local-response-contract.md#lisätietojen-ja-käsittelymerkinnän-vastaukset)
tarkentaa niiden pyynnön, kuittauksen ja revision yhdistelmät.
Revisiot ovat uusia läpinäkymättömiä tunnisteita, eivät kellonaikoja tai
varmuuskopion palautuksessa uudelleen käytettäviä juoksevia numeroita.

Jos revisio on vanhentunut, backend ei ylikirjoita uudempaa tietoa.
UI säilyttää käyttäjän tallentamattoman syötteen ja kertoo ristiriidasta.
Se ei yhdistä kenttiä automaattisesti eikä uusi pyyntöä vaihtamalla
odotettua revisiota tuoreeseen käyttäjän huomaamatta.
Sisältötallennus ei epäonnistu vain siksi, että erillinen lisätieto
muuttui, kun sen oma lähtörevisio on yhä voimassa.

### Kuittaus ja kadonnut vastaus

`mutationId` yksilöi yhden tallennusaikeen. Sama tunniste ja sama
validoitu pyyntö tarkoittavat saman operaation selvitystä tai sallittua
uusintaa. Tunnistetta ei vaihdeta vain aikakatkaisun kiertämiseksi;
samaa tunnistetta eri sisällöllä ei hyväksytä.

Onnistunut kuittaus kertoo vähintään operaation tunnisteen,
tietokokonaisuuden, tuloksen (muuttunut tai ennallaan) ja vahvistetun
revision. `Tallennettu` näytetään vasta, kun kuittaus koskee juuri
käyttöliittymän viimeisintä tallennettavaa syötettä. Vanha vastaus saa
kuitata vanhan pyynnön, mutta ei korvata sen aikana kirjoitettua tekstiä.

Hyväksytty sisältötallennuksen malli säilyttää onnistumisen vähimmäiskuittauksen
paikallisesti samassa transaktiossa muutoksen kanssa. Saman pyynnön uusinta ei silloin
kirjoita muutosta tai business-auditia kahdesti. No-opin kuittaus ei
kasvata business-revisiota. Kuittaus ei säilytä koko vanhaa raporttisisältöä.

[Yhden sisältötallennuksen hyväksytty malli](content-save.md) tarkentaa
rivitunnisteet, pyynnön, atomisen kuittauksen ja kadonneen vastauksen selvityksen.
[Kuittausten säilytys-, selvitysaika- ja pyyntökokorajat](receipt-retention-and-limits.md) on hyväksytty.
Tarkka skeema, kanonisointi ja backup/restore-kytkentä ovat avoimia.
Rajojen hyväksyntä ei hyväksy DDL:ää, kapasiteettikattoa tai automaattisen siivouksen teknistä kytkentää.
Tilakyselyn vastaus erottaa vahvistetun tuloksen, yhä käynnissä olevan
operaation ja tilanteen, jossa tulosta ei pystytä enää osoittamaan.
Kuittauksen puuttuminen ei yksin todista, ettei tallennusta tapahtunut.

Kadonneen vastauksen jälkeen käyttöliittymä selvittää saman operaation
tilan ja tarvittaessa lukee raportin nykyisen version.
Historiallinen onnistumiskuittaus ei todista, että sisältö on edelleen
raportin uusin versio. Palautus, myöhempi muutos tai kuittaustiedon
puuttuminen voi edellyttää uutta lukua ja näkyvää ristiriidan ratkaisua.
Epäselvää tilaa ei kuitata Tallennettu-tekstiksi tai automaattisesti uudeksi
kirjoitukseksi. Jo käynnissä olevan kirjoituksen keskeytys tai hylkäys
ei ole tietokantatransaktion kumoaminen.

Tämä toteuttaa [hyväksytyn poistumis- ja hylkäysmallin](module-and-desktop.md#automaattitallennus-ja-poistuminen):
Takaisin odottaa tarvittavan tallennuksen vahvistusta; hylkäys koskee
vain tallentamatonta syötettä. Rivitunnisteiden ensiluonti ja kuittauksen
kohdistus on kuvattu [hyväksytyssä sisältötallennuksen mallissa](content-save.md).
Tarkka tallennusviive ja toteutuskytkentä ovat vielä avoimia.

## Pilvihaku paikallisena operaationa

Pilvihaku voi kestää useita verkkopyyntöjä. Hyväksytty malli on lyhyt käynnistyskutsu
ja erillinen tilakysely, jotta yksi pitkä HTTP-vastaus ei omista koko hakua.
Käynnistyksen hyväksyminen tarkoittaa operaation alkamista, ei raporttien
tallentumista. Uutta yleistä työjonoa tai taustapalvelua ei tarvita.

Käyttöliittymä muodostaa ennen käynnistystä teknisen `operationId`-tunnisteen
ja hankkii sille [kertakäyttöisen käynnistysluvan](fetch-start-admission.md).
Start lähettää molemmat JSONissa. Backend validoi ne ja sitoo operaation itse
vahvistamaansa toimijaan, runtimeen ja työtilaan. Tunniste ei valitse
yritystä eikä anna käyttöoikeutta. Kadonnut käynnistysvastaus voidaan
selvittää tunnetulla tunnisteella.

Samassa työtilassa on yksi haku kerrallaan.
Kun operaation tila on yhä saman runtimen säilyttämä, sama tunniste
palauttaa saman operaation tilan. Eri tunnisteella aloitettu rinnakkainen
haku ei käynnistä toista tuontia. Valmistuneen mutta yhä säilytetyn
operaation sama tunniste ei aloita uutta kierrosta.

Jos operaation tilaa ei enää tunneta runtimen vaihduttua tai säilytysrajan
päätyttyä, tilakysely ei väitä sitä tekemättömäksi tai valmistuneeksi.
Client ei lähetä silloin vanhaa käynnistyspyyntöä automaattisesti uudelleen.
Uusi käyttäjän käynnistämä hakukierros käyttää uutta tunnistetta ja
aloittaa pilvisivutuksen alusta. Ajokohtainen muistissa säilytys ei lupaa
rajatonta tai restartin yli ulottuvaa käynnistyksen toistonestoa.

Tilarajapinnan hyväksytty sisältöjako:

- käynnissä / keskeytymässä / valmis / keskeytynyt / epäonnistunut
- varmasti tällä kierroksella uutena tallennettujen raporttien määrä
- samoiksi alkuperäisiksi todettujen aiempien raporttien määrä
- turvallinen ensisyy, erillinen myöhempi päättämisen lisävirhe ja tieto mahdollisesta selvitystä vaativasta tallennustuloksesta.

Käyttöliittymä lukee tilan rajatusti ajastetulla GETillä.
[Pilvihaun aika- ja määrärajat](read-api.md#hyväksytyt-haun-aika--ja-määrärajat)
sekä [pysäytysraja](reception.md#perumisen-ja-aikarajan-tarkennus) on
hyväksytty 17.11.2026. Myös alla kuvattu paikallinen tilakysely,
tilaversio ja lopputulosten säilytys on hyväksytty samana päivänä.
Myös [tarkat hakuvastaukset ja virhekoodit](local-fetch-contract.md) on hyväksytty.
Myös [päättämisen lisävirhe ja käyttäjäpalaute](fetch-finalization.md) on hyväksytty.
[Myöhäisen käynnistyksen eston mekanismi](fetch-start-admission.md) on hyväksytty 17.11.2026.
Vanhempi tilavastaus ei saa peruuttaa uudempaa määrää tai päätetilaa.
Tilakysely ei lue pilveä uudestaan eikä käynnistä tuontia.
Se ei palauta pilvicursoria, tokeneita, pilvi-URL:ia tai raporttisivuja.
[Määränäytön hyväksytty sopimus](read-api.md#haun-aikana-näkyvä-raporttimäärä)
säilyy: tuntematonta jäljellä olevaa kokonaismäärää ei näytetä nollana.

Haku kuuluu omistavan backend-runtimen seurattuihin operaatioihin myös
käynnistysvastauksen palautumisen jälkeen. Pelkkä HTTP-pyynnön päättyminen
ei vapauta taustalla jatkuvaa hakua maintenance- tai sulkurajoista.
Verkkohakua ei pidetä SQLite-transaktion sisällä. Sulku ja työtilan vaihto
estävät uudet kirjoitukset ja odottavat tai keskeyttävät omistetun työn
hallitusti ennen tietokannan ja resurssien sulkemista.
Tämä kytkentä on todistettava, ei oletettava nykyisen request-leasen perusteella.

Keskeytyspyyntö estää seuraavan työn, kun se tulee voimaan, ja selvittää
mahdollisen keskeneräisen raporttitransaktion tuloksen. Vasta sen jälkeen
julkaistaan lopullinen keskeytystila ja varmistettu määrä.
Varmistetut tuonnit säilyvät. Uudelleenkäynnistyksen tai palautuksen
jälkeen aiemman hakukierroksen täydellistä laskuria ei luvata, jos
ajokohtaista tilaa ei enää ole. Raportin löytyminen ei yksin osoita,
että juuri vanha hakukierros loi sen. Käyttäjän uusi haku aloittaa alusta.

### Hyväksytty tilakysely ja näkymän elinkaari

**Hyväksytty 17.11.2026.** Tämä täydentää hyväksyttyä
käynnistys–tila–keskeytys-jakoa. Kysely lukee vain omistavan paikallisen
backendin tilaa. Se ei tee pilvikutsua, jatka hakubudjettia tai uusi
pilvi-istuntoa. Luvut eivät muuta tallennuskuittausten erillistä
[2 minuutin selvitysrajaa](receipt-retention-and-limits.md).

| Tilanne | Hyväksytty toiminta |
| --- | --- |
| Näkyvä Työraportit-näkymä ja keskeneräinen haku | Seuraava tilan GET noin 1 sekunti edellisen vastauksen jälkeen; enintään yksi tilakysely kerrallaan. Ajastin ei kerää väliin jääneitä kyselyjä jonoksi. |
| Yksi paikallinen tilakysely | Enintään 5 sekuntia. Aikakatkaisu koskee tilan lukemista, ei hakuoperaatiota tai sen SQLite-transaktiota. Myöhäinen vastaus ei ohita nykyistä kysely- ja kontekstisidontaa. |
| Tilapäisesti epäonnistunut tilakysely | Enintään kolme automaattista uusintalukua, 5 / 10 / 30 sekuntia edellisen epäonnistumisen jälkeen. Onnistuminen palauttaa normaalin rytmin. Sen jälkeen vain käyttäjän **Tarkista haun tila** -toiminto; ei automaattista käynnistys-POSTia. |
| Näkymä piilossa tai poistettu käyttöliittymästä | Tilan kysely keskeytetään, mutta omistavan backendin haku jatkuu hyväksyttyjen hakurajojen sisällä. Palatessa tehdään yksi välitön paikallinen luku ja jatketaan tarvittaessa seurantaa. |
| Vahvistettu päätetila | Ajastettu kysely päättyy ja tulos jää näkyvään palautteeseen; pelkkä hetkellinen ilmoitus ei riitä. |

Käyttöliittymä säilyttää tunnetun `operationId`:n ennen käynnistystä.
Kadonnut käynnistys- tai perumisvastaus selvitetään saman operaation
lukemisella. Tilakyselyn aikakatkaisu tai paikallinen yhteysvirhe
ei muuta haun tilaa epäonnistuneeksi. Viimeiset varmistetut määrät
voidaan näyttää tekstillä **Haun tilaa ei saatu päivitettyä**.
Kun automaattiset uusintaluvut loppuvat, **Tarkista haun tila**
tekee uuden rajatun lukuyrityksen. Se ei ole **Hae raportit** -toiminto.

Automaattinen uusintaluku koskee vain tilapäistä lukuhäiriötä.
Paikallisen valtuuden menetys, vaihtunut konteksti, virheellinen vastaus
tai tuntematon operaatiotunniste eivät käynnistä samaa uusintasilmukkaa.
Piilottaminen ei nollaa jo käytettyä häiriötilanteen uusintabudjettia:
paluu sallii yhden tilan tarkistuksen; onnistuminen palauttaa seurannan.
Uloskirjautuminen, työtilan vaihto, palautus ja runtimen sulku noudattavat
hyväksyttyä [pysäytysrajaa](reception.md#perumisen-ja-aikarajan-tarkennus).
Niitä ei rinnasteta pelkkään näkymän piilottamiseen.

Näkymän uudelleenavaamista varten on hyväksytty yksi rajattu paikallinen
lukutoiminto. Reittiehdotus on `GET /work-report-fetches/current`.
Se palauttaa nykyisen oman aktiivisen operaation, muuten viimeisimmän
yhä säilytetyn oman lopputuloksen, muuten tiedon ettei tilaa ole saatavilla.
Se ei palauta hakuhistoriaa tai muiden toimijoiden operaatioita.
Paikallinen toimija, yritys, runtime ja lukuoikeus tarkistetaan kuten
tunnetun tunnisteen tilakyselyssä. Oman tilan puuttuminen ei todista,
ettei saman työtilan toisella toimijalla olisi aktiivista hakua.
Yhden aktiivisen haun raja vahvistetaan aina backendissä.
Reittinimen toteutuskytkentä säilyy erillisenä. Vastauskuori ja puuttuvan
tilan koodi on nyt hyväksytty [hakuvastausten sopimuksessa](local-fetch-contract.md).

### Hyväksytty tilaversio ja vanhojen vastausten käsittely

**Hyväksytty 17.11.2026.** Backend palauttaa yhden
johdonmukaisen tilakuvan: `operationId`, `statusVersion`, operaation
tila, varmistetut määrät ja rajattu turvallinen syy. Saman operaation
versio kasvaa vain käyttöliittymälle näkyvän tilan muuttuessa, ei GETistä.
Sama versio tarkoittaa samaa tilakuvaa. Varmistetut määrät eivät pienene.
Lopullinen tulos ja versio eivät enää muutu sen jälkeen, kun kaikki
omistetut kirjoitukset on selvitetty ja päätetila julkaistu.

Käynnistyksen, tilan luvun ja perumisen vastaukset noudattavat samaa
järjestystä. Client vertaa ensin paikallista kontekstia ja seurattavaa
operaatiota, vasta sitten versiota. Vanhempi vastaus ei pienennä laskuria,
palauta päätetilaa käynnissä olevaksi tai vaihda uuden operaation tilalle
vanhaa. Eri operaatioiden versionumeroita ei verrata keskenään.
Näkymän uudelleenavaus mitätöi vanhan havaitsijan vastaukset myös silloin,
kun seurattava operaatio on sama. Tämä ei mitätöi backendin operaatiota.

Tilakuva ja nykyisen/viimeisimmän operaation luku mahtuvat
[4 KiB:n paikalliseen vastausrajaan](local-responses-and-save-errors.md).
HTTP:n onnistunut tilaluku voi kertoa epäonnistuneesta hakuoperaatiosta;
operaation syytä ei siksi korvata HTTP:n onnistumisen tulkinnalla.
Luku ei palauta raporttisisältöä, pilvicursoria, salaisuuksia tai raakavirheitä.
Jokaisesta onnistuneesta tilan GETistä ei tehdä omaa info-lokitapahtumaa;
tarkempi diagnostiikka noudattaa [nykyistä laatusopimusta](quality-and-testing.md).

### Hyväksytty valmistuneen haun tuloksen säilytys

**Hyväksytty 17.11.2026.** Päättynyt hakuyhteenveto
säilytetään omistavan työtilaruntimen muistissa **enintään 60 minuuttia**
vahvistetusta päätetilasta ja **enintään 20 viimeisintä päättynyttä tulosta**.
Kun määräkatto ylittyy, vanhimpana päättynyt poistetaan ensin. Lukeminen
ei pidennä aikaa. Määräkatto, runtimen päättyminen tai työtilan korvaaminen
voi päättää saatavuuden aiemmin; tunnin saatavuutta ei luvata.
Säilytys sisältää rajatun tilatietueen ja sen sisäiset valtuutussidonnat,
ei raporttisivuja tai pilvitokeneita. Tarkistus tehdään myös tulosta luettaessa,
jotta siivousajastimen viive ei jatka näkyvää säilytysaikaa.

Aktiivista, keskeytymässä olevaa tai tallennustulokseltaan epäselvää
operaatiota ei poisteta tällä aika- tai määräkattosiivouksella.
Epäselvää kirjoitusta ei julisteta valmiiksi siivouksen vuoksi.
Yhden aktiivisen haun raja ja runtimen hallittu selvitys säilyvät.

Tuloksen poistuminen tarkoittaa vain, ettei kyseisen hakukierroksen
tilaa enää saada. Se ei tarkoita tekemätöntä hakua, epäonnistumista,
nollaa tuontia tai lupaa lähettää vanhaa käynnistyspyyntöä uudelleen.
Käyttöliittymä näyttää **Tämän haun yhteenveto ei ole enää saatavilla**,
ei arvaa syyksi vanhenemista, jos sitä ei tiedetä. Uusi käyttäjän
käynnistämä haku saa uuden tunnisteen ja aloittaa sovitusti alusta.
Saman tunnisteen käynnistyksen toistonesto on voimassa säilytetyn
merkinnän ajan; poistuneen ID:n ikuista tunnistamista ei luvata.

Tämä malli ei lisää SQLite-taulua, pysyvää hakuhistoriaa,
varmuuskopiosisältöä tai pilvikirjoitusta. SQLiteen vastaanotetut
raportit, toimiston muutokset ja liiketoiminta-audit säilyvät omien
sopimustensa mukaan. Teknisten lokien säilytys ja paikallisten
tallennuskuittausten hyväksytty 7 vuorokauden säilytys ovat eri asioita.

## Luottamusraja ja käyttöoikeudet

Backend vahvistaa paikallisen toimijan, aktiivisen yrityksen ja
toimintokohtaisen oikeuden jokaisessa luvussa, tallennuksessa ja
operaation tilakyselyssä. Tarkat permission-nimet täsmennetään erikseen.
Renderer ei saa antaa yritystä, toimijaa, tiedostopolkua, tietokantapolkua
tai pilven osoitetta valitsevia parametreja.

Raportti-, rivi-, revisio- ja operaatiotunnisteet ovat ulkoisia syötteitä.
Muoto ja pituus tarkistetaan; lapsirivi kuuluu juuri samaan raporttiin ja
yritykseen. Tunnisteen tietäminen ei anna oikeutta katsella toisen toimijan
tallennuskuittausta tai toisen yrityksen raporttia.
Puuttuva ja vieraan yrityksen raportti saavat saman turvallisen not-found-
tuloksen. Kielletyt kentät, väärät tyypit ja syötteen rajojen ylitys torjutaan.

Paikallinen käyttö ei vaadi pilvi-istuntoa. Pilvihaku tarkistaa lisäksi
pilven toimisto-oikeuden ja luotetun työtila–pilviyritys-sidonnan.
Työtilan vaihto tai palautus mitätöi vanhat ajastimet, operaatiot ja
kirjoitusvaltuudet. Myös operaation kuittauksen uudelleenluku on
valtuutettu luku, ei keino suorittaa vanha komento uudessa runtimessa.

## Koko- ja virhesopimus

Hyväksytyt 256 KiB ja 1 MiB koskevat raportin pilvisiirtosisältöä ja
pilvihaun vastausta. Paikallisessa tallennuskuoressa on lisäksi
rivitunnisteita, odotettu revisio ja operaatiotieto. Paikallisilla pyynnöillä
ja listan, avauksen, tilan sekä virheen vastauksilla on omat tavubudjettinsa. [Paikalliset pyyntökokorajat](receipt-retention-and-limits.md#paikallisten-pyyntöjen-kokorajat)
on hyväksytty: 384 KiB sisältötallennukselle, 64 KiB lisätiedoille ja 1 KiB pienille komennoille.
[Paikallisten vastausten kokorajat ja tallennusvirheiden käsittely](local-responses-and-save-errors.md)
on myös hyväksytty. Myös [sisältötallennuksen tarkat vastausrakenteet ja virhekoodit](local-response-contract.md)
sekä lisätietojen ja käsittelymerkinnän laajennus on hyväksytty.
Vähimmäisehto on, että hyväksytty enimmäissisältö
mahtuu paikalliseen tallennukseen ja lukemiseen metatietoineen.
Mitoitus kattaa koko ketjun main-proxysta backendiin ja API-clientiin.

Rajojen tarkistus ei perustu vain Content-Length-otsakkeeseen tai
JSONin jäsentämisen jälkeiseen tarkistukseen. Mahdollinen main-proxyn
rajattu vastauslukija suunnitellaan sen nykyisen omistajan kanssa;
tämä dokumentti ei muuta muiden moduulien kuljetussopimuksia.

Sisältötallennukselle hyväksytty virhesopimus säilyttää turvallisen `error`-merkkijonon
ja lisää Work Reportsille rajatun `code`-arvon sekä tarvittaessa
tunnettuihin kenttiin kohdistuvat validointivirheet.
API-client tarkistaa koodin ja kenttäviitteet; raw bodya ei näytetä.
Tuntematon tai pelkkä nykyisen proxyn `{ error: string }` saa turvallisen
yleispalautteen. Puuttuva koodi ei muutu onnistumiseksi.

Erikseen tunnistettavia tilanteita ovat ainakin kelvoton syöte,
vanhentunut revisio, saman operaatiotunnisteen eri sisältö,
oikeuden puute, maintenance-esto, puuttuva raportti ja tallennustuloksen
epäselvyys. Pilvihaun paikallinen tilakysely voi onnistua, vaikka itse
pilvihaku olisi päättynyt virheeseen; UI näyttää operaation tuloksen,
ei päättele onnistumista tilakyselyn HTTP-statuksesta.

## Kohdan 5 hyväksytty tarkennus

[Hyväksytty desktopin näkymä-/elinkaarisopimus](desktop-views-and-lifecycle.md)
lukitsee yllä kuvatut reittinimet hyväksytyssä sopimuksessaan ja lisää vain
bodyttoman POST /work-reports/:reportId/save-results/:mutationId/close
-kontrollin. Sen sulkutodistus ei muuta GET-tuloskyselyn committed/running/unknown-
semantiikkaa. Lisäksi on hyväksytty ei-salainen näkymäkontekstin esiehto
ja rajattu main-kyvykkyys; olemassa olevat tallennusbodyt säilyvät.
Nämä lisäykset hyväksyttiin kohdassa 5 17.11.2026; toteutuskytkennät
ja ajonaikainen näyttö ovat vielä tekemättä.

## Todentaminen ja seuraava suunnittelupala

[Diagnostiikka, audit ja testit](quality-and-testing.md) kulkevat toteutuksen
rinnalla. Tallennuskuittaus ja hakuoperaation tila eivät ole teknisiä
lokeja. Raporttisisältö, vapaat viestit, tunnukset ja tokenit eivät kuulu
tekniseen lokiin. Business-audit pysyy muutoksen transaktiossa.

Tulevan toteutuksen testit kattavat:

- lisätiedon tallennus ilman työversion syntyä; sisällön, viestin ja tilan eristys
- ensityöversio, rivien lisäys/poisto, tyhjän valinnaisen tiedon säilyminen ja hyväksytyt rajat
- vanhentunut revisio, erillisten osien rinnakkaiset muutokset ja muuttumaton no-op
- kadonnut kuittaus, saman pyynnön uusinta, sama tunniste eri sisällöllä ja vanha UI-vastaus
- enimmäissisältö metatietoineen kaikkien kuljetusrajojen läpi
- pilvihaun kadonnut käynnistysvastaus, kaksoispainallus, tilan uusintaluku ja keskeytys
- osittainen tuonti, ristiriita ja epäselvän tuloksen rehellinen määrä
- vieraan yrityksen tunnisteet, kielletyt kirjoituskentät ja suorat API-pyynnöt
- työtilan vaihto, sulku ja palautus kesken ajastetun tallennuksen tai vastauksen jälkeen jatkuvan haun.

Myös [sisältötallennuksen malli](content-save.md) on hyväksytty.
Myös [kuittausten säilytys-, selvitysaika- ja paikalliset pyyntökokorajat](receipt-retention-and-limits.md) on hyväksytty.
Myös [paikalliset vastausrajat ja tallennusvirheiden käsittely](local-responses-and-save-errors.md) on hyväksytty.
Myös [sisältötallennuksen tarkat vastausrakenteet ja virhekoodit](local-response-contract.md) on hyväksytty.
Myös [lisätietojen ja käsittelymerkinnän vastaukset](local-response-contract.md#lisätietojen-ja-käsittelymerkinnän-vastaukset) on hyväksytty.
Myös [listan ja raportin avaamisen vastausrakenteet](local-read-contract.md) on hyväksytty.
Myös [alkuperäisen erillinen katselu](local-read-contract.md#alkuperäisen-erillinen-katselu) on hyväksytty.
Myös [listan haku- ja lajittelupyynnöt](local-list-query.md)
sekä [PDF:n käyttöpolku ja toteutuslinja](pdf-and-print.md) on hyväksytty.
Kohdassa 6 hyväksytty [PDF:n HTTP- ja IPC-sopimus](pdf-preview-contract.md) määrittää paikallisen valmistelupyynnön ja Electronin katselu-, tulostus- ja vientitoiminnot.
Hakutilan kysely-, versio- ja säilytysmalli on hyväksytty 17.11.2026.
Myös [käynnistys-, tila-, puuttuvan tilan ja perumisen vastausrakenteet](local-fetch-contract.md)
on hyväksytty. Myös [päättämisen lisävirhe ja odotusrajat](fetch-finalization.md)
ja [käynnistysluvan elinkaari](fetch-start-admission.md) on hyväksytty. [Diagnostiikan kytkentä](quality-and-testing.md#hakuoperaation-tila-ja-diagnostiikka) todennetaan samassa toteutuspalassa. [SQLite- ja palautussopimus](desktop-storage-and-recovery.md) määrittää pysyvät tiedot. DDL, permissionien kytkentä ja runtimen sulku- ja palautuspolut viimeistellään toteutuspalassa. Uusi kuittaustyyppi vaatii oman säilytys- ja palautussopimuksensa.

Paikallisen API:n perustaminen ei aloita kahden koneen synkronointia,
laskutusliitosta tai pilven kirjoitusoikeutta. [Katselmuksen yhteenveto](README.md#koko-ketjun-katselmus) yhdistää sovitut rajat.
