# Työraportit-moduuli ja desktop

**Moduulijako ja paikallisen tietomallin perusrakenne hyväksytty 16.11.2026.**
[Kokonaisuuden eteneminen](README.md).
SQLite-tallennusta ja tulevia moduuliyhteyksiä tarkentaa
[paikallinen tietomalli](local-data-and-module.md); tuontia
[vastaanottosuunnitelma](reception.md). Tarkat toteutussopimukset ovat avoinna.

## Moduulin vastuu

[Work Reportsin vastuudokumentti](../../modules/work-reports.md) omistaa
hyväksytyn moduulirajan. Moduuli omistaa alkuperäisen työraportin,
sen dokumenttiin kuuluvat työ- ja tarvikerivit, toimiston paikallisen
työversion, lisätiedot ja käsittelymerkinnän sekä niiden paikallisen tallennuksen.
Itsenäiset operatiiviset työaika- ja materiaalitapahtumat kuuluvat
suunnitelluille Work Entries- ja Material Entries -moduuleille.
Raja on sovitettu [moduulirajoihin](../module-boundaries.md),
[laskutuksen työnkulkurajoihin](../invoicing-workflow-boundaries.md) ja
[integraatiomatriisiin](../module-integration-matrix.md).
Work Reportsin toteutus on edelleen suunnitteilla.

[Work Orders](../../modules/work-orders.md) vastaa työn suunnittelusta.
[Reporting](../../modules/reporting.md) kokoaa tietoa lähdemoduuleista.

## Ensimmäisen raportin sisältö

Yksi raportti koskee yhtä kohdetta ja voi sisältää kirjauksia usealta
päivältä. Raportilla on pysyvä tunniste ja työntekijän antama nimi,
joka näkyy myös desktopissa. Kohteen nimi ja työosoite ovat erillisiä
tekstikenttiä. Kohteeseen voi lisätä valinnaisen taloyhtiön tai
isännöintitoimiston nimen. JSON-luonnoksessa tieto on
`site.organizationName`. Päiväkohtaisessa kirjauksessa voi olla työn
kuvaus, työaika ja tarvikerivejä.

Työaika tallennetaan tunnin sadasosina ja tarvikemäärä valitun yksikön
sadasosina. JSONissa arvot kulkevat kokonaislukuina. Kenttäehdotukset ovat
kirjauksen `workHoursHundredths` ja tarvikerivin `quantityHundredths`.
Esimerkiksi 7,25 h tallennetaan arvona `725` ja 4,5 l arvona `450`
yksiköllä `l`.

Tarvikkeiden vakiovalinnat ovat samat kuin laskutuksessa (`h`, `kpl`,
`pv`, `km`, `erä` ja `pak`). Oma yksikkö, kuten `kg`, `m` tai `l`,
validoidaan [laskutuksen yksikkösäännöillä](../invoicing-mvp-implementation-plan.md#ensimmäiset-laskutusyksiköt).

Vapaaehtoinen viesti toimistolle kuuluu koko raporttiin. Se kulkee
kirjausten kanssa samassa lähetyksessä ja näkyy alkuperäisenä desktopin
raporttinäkymässä. Työjakso, kirjattu kokonaistyöaika ja tarvikekooste
johdetaan kirjauksista. Tarvikekoosteessa summataan saman nimikkeen
määrät, kun myös yksikkö on sama.

## Lähetyksen vähimmäistiedot

- Raportin nimi sekä kohteen nimi tai työosoite ovat pakollisia.
  Tekstissä on oltava vähintään yksi merkki ympäröivien välilyöntien ja
  muiden tyhjämerkkien poistamisen jälkeen.
- Raportissa on oltava vähintään yksi työ- tai tarvikekirjaus tai viesti
  toimistolle. Pelkkä viesti riittää sisällöksi, kun siinä on vähintään
  yksi muu merkki kuin tyhjämerkki.
- Päiväkohtaisessa kirjauksessa on työpäivä sekä työn kuvaus, työaika
  tai tarvikerivi. Yksi näistä sisällöistä riittää. Pelkkä ehdotettu
  työpäivä ei täytä sisältöehtoa. Tarvikerivi tarvitsee nimikkeen,
  määrän ja yksikön.
- Taloyhtiön tai isännöintitoimiston nimi on valinnainen lisätieto.
  Sovellus luo raporttitunnisteen ja asettaa siirtomuodon version.

Luonnoksen voi tallentaa keskeneräisenä. Android tarkistaa ehdot
lähetettäessä ja pilvibackend tarkistaa ne uudelleen ennen tallennusta.

## Myöhempi kohdelista ja kuittikuvat

- **Kohdelista.** Mahdollinen kohdeviittaus käyttää pysyvää tunnistetta
  ja [Sites-vastuun](../invoicing-workflow-boundaries.md#sites-on-valinnainen-tarkennus)
  julkista sopimusta. Raportti säilyttää lähetyshetkellä näkyneen
  kohdetekstin, jotta vanha raportti avautuu myös silloin, kun luettelon
  kohde nimetään uudelleen tai poistuu käytöstä. Mallin pitää tukea
  raportteja sekä kohdeviitteellä että vapaalla kohdetekstillä. Toimistolta
  mobiiliin julkaistavan luettelon sisältö, oikeudet ja offline-käyttö
  päätetään kohdelistaa suunniteltaessa.
- **Kuitti- ja kohdekuvat.** Säilytä ensimmäisestä versiosta alkaen
  sama raporttitunniste luonnoksessa, siirrossa ja desktopin tallennuksessa.
  Myöhempi liitetietue saa oman tunnisteensa ja liittyy raporttiin
  yritysrajan sisällä raporttitunnisteella. Kuva tallennetaan erilliseen
  tiedostovarastoon, jonka kohteeseen liitetietue viittaa. Kuvan
  tallennus- ja siirtotila kuuluvat liitteelle. Näin kuva voidaan liittää
  myös lukittuun raporttiin sen alkuperäisen sisällön säilyessä.
  Sovi liitteiden oikeudet, tiedostojen koko- ja sisältörajat, säilytys,
  varmuuskopiointi ja keskeneräisen siirron käsittely liitevaiheessa.
  [Tietomallin liiteperiaate](../data-model-principles.md#liitteet-ja-tiedostot)

Pysyvä raporttitunniste ja versionoitu siirtomuoto mahdollistavat
laajennukset. Säilytä aiemmin lähetettyjen raporttien luettavuus myös
myöhempien tietomalli- ja siirtomuotomuutosten jälkeen. Kytke kohdelista
ja liitteet omien rajattujen sopimustensa kautta, kun ne toteutetaan.

## Raportin ja laskun yhteiset tiedot

**Vastaavuus tarkistettu lähdekoodista 17.11.2026.**
Hyväksytty JSON käyttää `workHoursHundredths`- ja
`quantityHundredths`-kokonaislukuja. Aiemman keskusteluluonnoksen
`workMinutes` ja `quantity: "5.00"` eivät ole tuettuja v1-aliasnimiä.
240 minuuttia vastaa 400 tunnin sadasosaa; kentän uudelleennimeäminen
ei riitä vanhan minuuttiesimerkin muunnokseksi. Suunnitelma ei aloita
vanhan datan migraatiota tai pyöristyssääntöjen muuttamista.

| Raportissa | Merkitys | Tulevan laskurivin määräkartta |
| --- | --- | --- |
| `workHoursHundredths: 400` | 4,00 h | `quantityHundredths: 400`, `unit: "h"` |
| `quantityHundredths: 500`, `unit: "kg"` | 5,00 kg | Samat määrä ja yksikkö. |
| `quantityHundredths: 450`, `unit: "l"` | 4,50 l | Samat määrä ja yksikkö. |

Laskutuksen vakiot ovat h / kpl / pv / km / erä / pak.
m, kg ja l kelpaavat omina yksikköinä samalla 1–8 UTF-16-yksikön
kirjain/numero/piste/yhdysmerkki-säännöllä.
Lomakkeiden pilkku tai piste ja kahden desimaalin täsmällinen muunnos
sopivat yhteen; JSON ei välitä määrää lukumerkkijonona.

Todisteet:
[laskurivin tyyppi ja vakiot](../../../apps/backend/src/modules/invoicing/domain/invoiceDraft.ts),
[yksikkösäännöt](../../../apps/backend/src/modules/invoicing/domain/invoiceDraftRules.ts),
[laskennan sadasosaskaala](../../../apps/backend/src/modules/invoicing/domain/invoiceLineBaseCalculation.ts),
[lomakemuunnos](../../../apps/web/src/features/invoicing/form/invoiceDraftFormMapping.ts)
ja [yhteinen raporttiesimerkki](cloud-relay.md#json-esimerkki-monipäiväisestä-raportista).

Määräesityksen vastaavuus ei tee raportista laskun DTO:ta.
Laskurivin hinnat, verot, alennukset, asiakas ja snapshot jäävät
Invoicingin sääntöihin. Työraportin tiukemmat tunti-/määrärajat
ja nollan hylkääminen säilyvät; laskutuksen perustarkistuksen eroa
ei korjata tämän vertailun sivutyönä.
Tämä on lähde- ja sopimusarvio, ei testattu raportista laskuksi -muunnos.


| Työraportin ehdokas | Käyttö mahdollisessa laskuluonnoksessa |
| --- | --- |
| Kohde tai työosoite | Ehdotus laskun kohde- tai toimitustekstiksi. Asiakas ja laskun vastaanottaja ratkaistaan erikseen. |
| Kirjausten työpäivät | Lähtötieto suoritusjaksolle. Lasku- ja eräpäivä määräytyvät laskutuksessa. |
| Työn kuvaus ja työ- tai tarvikerivin nimike | Ehdotus laskurivin kuvaukseksi. Raportin alkuperäinen teksti säilyy. |
| Työaika sekä tarvikkeen määrä ja yksikkö | Sama sadasosatarkkuus kuin laskurivin määrässä. Tuntirivin yksikkö on `h`. |
| Vapaa viesti toimistolle | Taustatieto laskuluonnosta valmisteltaessa. Laskulle päätyvän tekstin valitsee toimisto. |

Nykyisellä laskuluonnoksella on `performancePeriod`, `deliveryAddressText`
sekä rivillä `description`, `quantityHundredths` ja `unit`.
Laskuehdotus voi käyttää raportin määrää ja yksikköä sellaisenaan, kun
kirjattu määrä laskutetaan kokonaan. Raporteissa voidaan käyttää samoja
nimiketekstejä kuin laskutuksessa. Mahdollisen nimikelistan lähde ja
pysyvät nimikeviittaukset suunnitellaan erikseen.

Sama pysyvä raporttitunniste säilyy lähetyksestä paikalliseen raporttiin
ja toimii myöhemmin laskuluonnoksen lähdeviitteenä. Mahdollisten
rivitunnisteiden tarve ratkaistaan laskutusliitoksen sopimuksessa.

[Invoicing](../../modules/invoicing.md) omistaa laskutettavuuden,
hinnoittelun, alennukset, ALV:n, maksutiedot, laskunumeroinnin, hyväksynnän
ja snapshotit. Toimisto voi käyttää desktopissa näkyvää raporttia
manuaalisen laskun pohjana. Myöhempi laskuluonnoksen muodostus
suunnitellaan Invoicingin julkisen application-sopimuksen kautta.
Lähdeviite ja mahdollinen raporttiversio säilytetään. Suunnittele
toiston ja kaksoislaskutuksen esto sekä tarkistus ennen laskun hyväksymistä.

Tuleva paikallinen AI-toimija voi käyttää kirjauksia ja työntekijän
viestiä taustatietona laskuluonnosehdotukselle, kun toimijalla on siihen
erikseen hyväksytyt oikeudet. Viesti käsitellään käyttäjän syötteenä
agentin ohjeista erillään. Toimisto tarkistaa ehdotuksen ja selvittää
epäselvät kohdat ennen laskun hyväksymistä.

Raportin tekijänimen ja mobiilin paikallisen profiilin
[malli on hyväksytty](android.md#oma-nimi-profiili-ja-raportin-tekijänimi)
17.11.2026 vapaaehtoisena sisältölaajennuksena. Nimi on itse ilmoitettu
ja näkyisi raportin otsikon yläpuolella; varmennettu lähettäjä säilyy UID:nä.

## Desktopin ensimmäinen käyttönäkymä

**Hyväksytty 16.11.2026:** manuaalisen pilvihaun ja paikallisen lukemisen
lisäksi toimisto voi muokata työraporttia desktopissa ja vaihtaa
paikallisen Käsittelemätön / Käsitelty -merkinnän käsin. Merkintää ei
automatisoida ensimmäisessä versiossa. Työntekijän viesti säilyy
alkuperäisenä, ja toimistolla on oma **Toimiston lisätiedot** -kenttä.
Paikallisen työversion voi tallentaa keskeneräisenä
[hyväksytyillä tallennusehdoilla](#työversion-tallennusehdot).
Laskun muodostaminen raportista ja siihen mahdollisesti liittyvä
automaatio suunnitellaan myöhemmin.

Alla erotetaan hyväksytyt käyttöpäätökset vielä täsmennettävistä
toteutusehdotuksista. Suunnittelu alkaa toimiston käyttötuloksesta
ja etenee paikallisen tallennuksen kautta pilvihakuun.

### Lista ja raportin avaus

[Hyväksytty lukuvastaussopimus](local-read-contract.md) määrittelee
näiden näkymien paikallisen API:n tietosisällön. Ulkoasu noudattaa
edelleen alla sovittua laskutuslistan mallia.

- **Työraportit** avaa nykyisessä moduulinavigaatiossa aktiivisen
  yritystyötilan paikallisen raporttilistan. Näkymän avaaminen ei
  käynnistä pilvihakuja.
- Tiiviin taulukon sarake-ehdotus on raportin nimi, kohde ja
  **Saapunut pilveen** sekä paikallinen **Käsittelytila**.
  Kohteesta näytetään annettu nimi tai osoite.
  Pilven vastaanottoaika erotetaan raportin työpäivistä ja
  paikallisesta tuontiajasta. Uusimmat pilveen saapuneet raportit
  ehdotetaan kummankin käsittelyryhmän alkuun
  [alla kuvatulla tavalla](#listan-suodatus-ja-version-näyttäminen).
  Vastaanottoaika tulee palvelimen muodostamasta kentästä;
  [hakusopimuksen ehdotus](read-api.md#onnistunut-hakuvastaus)
  määrittelee sen siirtomuodon.
- Raportin nimestä avautuu saman moduulin raporttinäkymä. Siinä näkyvät
  nimi, annetut kohdetiedot, mahdollinen taloyhtiö tai isännöintitoimisto,
  päiväkohtaiset kirjaukset, tarvikkeet sekä toisistaan erotetut
  **Työntekijän viesti** ja **Toimiston lisätiedot**.
  Lista ja avaus näyttävät tallennetun toimiston työversion,
  jos sellainen on olemassa, muuten alkuperäisen. Näkyvä versio kerrotaan
  selvästi. **Näytä alkuperäinen** avaa työntekijän lähettämän aineiston
  lukutilassa. [Hyväksytty erillisen katselun sopimus](local-read-contract.md#alkuperäisen-erillinen-katselu)
  tarkentaa vastauksen ja paluun keskeneräiseen muokkaukseen.
  Viestin rivinvaihdot säilyvät ja teksti näytetään tekstinä.
- Työjakso, kirjattu tuntisumma ja tarvike-erittely johdetaan
  kokonaan näkyvän version kirjauksista. Puuttuva työaika ei muutu kirjatuksi
  nollaksi. Pelkän viestin raportti avautuu ilman tyhjiä työ- ja
  tarviketaulukoita. Yhteenveto näyttää vain annetusta aineistosta
  johdettavat tiedot.
- **Takaisin työraportteihin** palauttaa listaan. Molemmat näkymät
  toimivat paikallisesta kannasta myös verkotta ja uudelleenkäynnistyksen
  jälkeen.

### Listan suodatus ja version näyttäminen

**Hyväksytty 16.11.2026.** Työraporttilistan ulkoasu ja lajittelun
käyttötapa noudattavat nykyistä laskulistaa. Avattaessa näytetään
**Käsittelemättömät ensin ja Käsitellyt niiden jälkeen**. Molemmat
ryhmät ovat oletuksena mukana; käsiteltyihin pääsy ei edellytä
suodattimen vaihtamista.

Nykyisen laskulistan vertailukohtina ovat
[ryhmitelty listanäkymä](../../../apps/web/src/features/invoicing/components/InvoiceWorkspaceListView.tsx)
ja [ryhmän lajittelu- ja sivutusohjaimet](../../../apps/web/src/features/invoicing/components/ApprovedInvoiceListSection.tsx).
Lajittelu valitaan valikosta. Työraporttien sarakkeet ja
lajittelukentät perustuvat raportin omiin tietoihin.

**Hyväksytty 16.11.2026.** Lajitteluvalinnat ovat pilveen saapumisen
mukaan **uusin ensin** (oletus), **vanhin ensin**, **raportin nimi A–Ö**
ja **kohde A–Ö**. Ryhmien järjestys pysyy Käsittelemättömät / Käsitellyt;
valittu lajittelu järjestää raportit kunkin ryhmän sisällä.

**Rivejä sivulla** noudattaa Laskutus-työtilan sivutettuja listoja.
Omistaja vahvisti eron 16.11.2026: valinta koskee paikallista listaa;
[pilvihaun](read-api.md) 20 raportin tekninen enimmäiserä on siitä erillinen.
Listan valinnat:
vaihtoehdot ovat **5 / 20 / 50 / 100**, oletuksena **20**.
Kummallakin ryhmällä on oma valinta ja edellinen/seuraava-sivutus.
Lajittelun tai rivimäärän muuttaminen palauttaa kyseisen ryhmän
ensimmäiselle sivulle. Suodatus ja lajittelu koskevat koko ryhmää ennen
sivun rajaamista. Nykyiset laskutuksen
[oletukset](../../../apps/web/src/features/invoicing/approved/approvedInvoiceListFilters.ts)
ja [sivun vaihtamisen käytäntö](../../../apps/web/src/features/invoicing/hooks/useApprovedInvoicePage.ts)
ovat vertailukohta.

**Hyväksytty listamalli.** Ryhmät esitetään laskulistan tapaan omina
taulukko-osioinaan otsikoineen ja lukumäärineen. Paikallinen tekstihaku
ja valinnainen käsittelytilan suodatin
**Kaikki / Käsittelemättömät / Käsitellyt** täydentävät listaa.
Kaikki näyttää molemmat ryhmät. Tyhjän ryhmän tilanne kerrotaan erikseen.
Sarakkeet ja ohjainten sijoittelu täsmennetään ennen toteutusta.
[Hyväksytty hakusopimus](local-list-query.md) tarkentaa hakukentät,
lajitteluavaimet, tasatilanteiden järjestyksen ja pyyntörytmin.

**Toteutuksen rajaus.** Olemassa olevan
[jaetun listakokonaisuuden](../../../apps/web/src/shared/invoiceList/index.ts)
lajitteluvalikko, sivukokovalitsin ja sivutus ottavat tietonsa parametreina,
joten niiden uudelleenkäyttö selvitetään ensin. Nykyinen
`InvoiceListTable` edellyttää laskun päiväys-, eräpäivä- ja summakenttiä;
sitä ei voi käyttää työraportille sellaisenaan. Työraportti saa omat
sarakkeensa nykyisiä UI-periaatteita ja yhteisiä tyylejä noudattaen.
Work Reports omistaa oman hakunsa, listatilansa ja lajittelusopimuksensa.
Laskutuksen feature-komponentit ja CSS-moduulit ovat ulkoasun
vertailukohtia, eivät uuden featuren suoria riippuvuuksia.
Noudata [webin rakenneohjetta](../web-frontend-structure.md);
mahdollinen yhteisen taulukkoprimitiivin irrotus arvioidaan erikseen.

Haku kohdistuu näkyvän version raportin nimeen, kohteen nimeen,
osoitteeseen ja valinnaiseen taloyhtiö-/isännöintitekstiin aktiivisessa yritystyötilassa. Se käyttää paikallisesti
tuotuja raportteja. Pilvestä hakeminen on erillinen **Hae raportit**
-toiminto. Listan latausvirhettä ei esitetä tyhjänä hakutuloksena.

Version näyttämisen ehdotuksessa nimen yhteydessä näkyy
**Toimiston työversio**, jos raportin sisältöä on korjattu paikallisesti.
Kohdan 5 hyväksytty tarkennus näyttää **Toimiston lisätietoja** -tiedon
avatussa raportissa; listan nykyistä DTO:ta ei laajenneta sitä varten.
Nämä erotetaan manuaalisesta Käsittelemätön / Käsitelty -tilasta;
ne eivät väitä sisältöä valmiiksi tai laskutetuksi. Tallentamattomat
muutokset näkyvät syöttönäkymässä erikseen.

Raportista listaan palattaessa ehdotetaan säilytettäväksi saman työtilan
haku, suodatin ja lajittelu. Käsitellyksi merkitty raportti siirtyy
oletusnäkymän alempaan ryhmään vasta vahvistetun tilatallennuksen jälkeen.
Jos käytössä on Käsittelemättömät-suodatin, raportti poistuu siitä vasta
samalla vahvistuksella. Palaute kertoo muutoksen ja raportin löytymisen
Käsitellyt-ryhmästä. Epäonnistuminen säilyttää aiemman tilan ja ryhmän.
Sama sääntö toimii myös palautettaessa raportti käsittelemättömäksi.
Työtilaa vaihdettaessa aiemman työtilan raportteja tai hakutuloksia
ei näytetä uudessa työtilassa.

Tyhjät tilat erotetaan: paikallisia raportteja ei vielä ole, valitussa
käsittelytilassa ei ole raportteja tai tekstihaku ei löydä osumia.
Näytä tilanteeseen sopiva toiminto, kuten Hae raportit, Kaikki tai
hakutekstin tyhjentäminen. Tyhjä paikallinen lista ei todista pilveä tyhjäksi.

### Paikallinen muokkaus ja käsittely

Muokkaus ja manuaalinen käsittelymerkintä ovat hyväksyttyjä
ensiversion ominaisuuksia.

**Hyväksytty 16.11.2026:** työntekijän lähettämä viesti säilyy
alkuperäisenä myös toimiston työversiota muokattaessa. Toimisto täydentää
omia tietojaan erilliseen **Toimiston lisätiedot** -kenttään.
Lisätiedot kuuluvat paikalliseen raporttiin ja samaan yritystyötilaan;
niitä ei lisätä työntekijän lähettämään JSONiin tai lähetetä pilveen
tai työntekijälle. Uusintahaku säilyttää ne, ja ne kuuluvat työtilan
varmuuskopioon.

Käyttöä ohjaavat hyväksytyt [muokkauskentät](#muokkausnäkymän-kentät)
ja [automaattitallennus](#automaattitallennus-ja-poistuminen).
Seuraavan teknisen työversiomallin tarkka tallennusrakenne ja
rajapinnat täsmennetään toteutussopimuksessa:

- Työntekijän alkuperäinen raportti säilyy muuttumattomana.
  Raportilla on koko ajan sama yritysrajattu tunniste ja yksi paikka
  listassa. **Muokkaa** avaa sisällön paikallisen työversion; ensimmäinen
  tallennettu sisältökorjaus luo sen saman raportin yhteyteen.
  Pelkkä Toimiston lisätiedot -kentän muutos voidaan tallentaa raportin
  paikalliseksi lisätiedoksi ilman alkuperäisen sisällön kopiointia.
  Käyttäjän ei tarvitse luoda tai nimetä uutta raporttia.
- Paikallinen backend validoi ja tallentaa sovitut muutokset atomisesti.
  Lisätietokentän tallennus ei ylikirjoita raportin muuta sisältöä.
  Automaattisen tallennuksen ja poistumisen käyttöehdot on kuvattu
  [hyväksytyssä tallennuskäytöksessä](#automaattitallennus-ja-poistuminen).
  Jo vahvistetut tallennukset säilyvät myös muokkauksen päättyessä.
- Sovittuun kenttäjakoon kuuluvat raportin nimi, kohdetekstit sekä työ- ja tarvikerivit.
  Toimiston lisätiedot on oma valinnainen monirivinen tekstikenttänsä.
  Sen tekninen nimiehdotus on `officeNotes`; työntekijän `officeMessage`
  luetaan alkuperäisestä raportista. Raporttitunniste, varmennettu
  lähettäjä ja pilven vastaanottoaika eivät ole muokattavia sisältökenttiä.
  Backend sallii vain sovitut paikalliset muutokset ja estää alkuperäisen
  viestin tai tunnistetietojen muuttamisen myös suorassa API-pyynnössä.
  UI:n lukutila ei yksin suojaa niitä. Työversion
  [tallennuksen vähimmäisehdot](#työversion-tallennusehdot) on sovittu.
  [Pituus- ja lukuarvorajat](validation-and-limits.md) on hyväksytty.
  Muutosten jäljitettävyyden tarkka sopimus määritellään ennen toteutusta.
- Ensituonti asettaa raportin **Käsittelemätön**-tilaan. Toimisto
  vaihtaa tilan erillisellä **Merkitse käsitellyksi**-toiminnolla ja voi
  palauttaa sen käsittelemättömäksi. Avaaminen, muokkaaminen ja
  uusintahaku eivät vaihda tilaa automaattisesti. **Käsitelty** kertoo
  toimiston oman käsittelyn tilan; se ei todista laskutusta.
- Muokkaus ja käsittelytilan muutos ovat erillisiä paikallisia
  käyttötapauksia. Kumpikaan tallennus ei saa ylikirjoittaa toisen
  ajantasaisia tietoja. Backend tarkistaa aktiivisen työtilan ja
  toimintokohtaisen oikeuden. Paikallinen käyttö toimii verkotta.
- Uusintahaku vertaa pilven raporttia tallennettuun alkuperäiseen.
  Sama sisältö ei korvaa paikallista työversiota tai käsittelytilaa.
  Ristiriita säilyttää kaikki jo tallennetut tiedot ja näkyy käyttäjälle.
  Paikallisia korjauksia ja käsittelymerkintää ei lähetetä pilveen.

Alkuperäinen raportti, työversio ja käsittelytila kuuluvat saman
yritystyötilan varmuuskopioon. Pilvestä uudelleenhaku ei palauta
varmuuskopion jälkeen tehtyjä paikallisia korjauksia tai käsittelymerkintöjä.
Sovi työversion muutos- ja versiotiedot sekä audit ennen toteutusta.
Täyttä käyttäjälle selattavaa revisiohistoriaa ei ole vielä päätetty.

Myöhempi laskuluonnos voi käyttää toimiston tarkistamaa työversiota.
Invoicingin sopimus määrittää käytetyn lähdeversion, tietojen snapshotin
ja kaksoislaskutuksen eston. Raportin myöhempi muokkaus ei saa
hiljaisesti muuttaa jo muodostettua laskua.

### Työversion tallennusehdot

**Kohdan 4 tarkennus hyväksytty 17.11.2026:** työversion kirjauksen
päivä saa puuttua; annettu päivä on kelvollinen kalenteripäivä.
Alkuperäisen jokainen kirjaus vaatii edelleen päivän. Tämä tarkentaa
alla olevaa keskeneräisen työversion ehtoa.

**Hyväksytty 16.11.2026.** Toimiston paikallisen työversion saa
tallentaa keskeneräisenä seuraavin ehdoin:

- Raportin nimi on annettu. Kohteesta on annettu nimi tai osoite.
  Kummassakin vaaditaan vähintään yksi muu merkki kuin tyhjämerkki
  ympäröivien välilyöntien poistamisen jälkeen.
- Annetut tunnit ja tarvikerivit ovat kelvollisia. Työaika ja määrät
  noudattavat sovittua sadasosatarkkuutta. Tarvikerivillä on nimike,
  kelvollinen määrä ja vakio- tai oma yksikkö
  [raportin tietomallin mukaisesti](#ensimmäisen-raportin-sisältö).
  Puuttuva tuntiarvo säilyy puuttuvana.
- Muu sisältö saa olla keskeneräistä. Paikallinen tallennus ei edellytä
  vähintään yhtä kirjausta tai uutta viestiä. Annettujen arvojen muoto-,
  tyyppi- ja turvallisuusrajat tarkistetaan myös keskeneräisessä versiossa.
- Työntekijän alkuperäinen raportti ja viesti säilyvät. Tallentaminen ei
  merkitse raporttia käsitellyksi tai laskutetuksi eikä lähetä sitä pilveen.

Paikallisen työversion tallennus ja työntekijän lähetyksen validointi
ovat eri käyttötapauksia. Mobiilin ja pilven
[lähetysehdot](#lähetyksen-vähimmäistiedot) säilyvät ennallaan.
Uudelleenkäytä yhteiset kenttäsäännöt, mutta älä löysennä pilvestä
tuotavan alkuperäisen raportin validointia työversion keskeneräisyyden vuoksi.
Paikallinen backend tarkistaa tallennusehdot ja yritysrajan.

Virheellisiä annettuja tunteja tai osittain täytettyä tarvikeriviä ei
muuteta hiljaisesti nollaksi tai poisteta tallennuksessa. Näytä virhe
kentän yhteydessä ja anna korjata arvo tai poistaa tarpeeton rivi.
Tarkat numeeriset rajat ja tekstien enimmäispituudet on hyväksytty
[validointi- ja kokorajoissa](validation-and-limits.md) 16.11.2026.

### Muokkausnäkymän kentät

**Hyväksytty 16.11.2026.** Raportin katselussa toimisto voi
kirjoittaa suoraan **Toimiston lisätiedot** -kenttään. Muiden tietojen
korjaaminen avataan **Muokkaa**-toiminnolla Työraportit-moduulin omaan
työalueeseen. Molemmissa käsitellään samaa raporttia. Muokkausnäkymä
kertoo, että muutokset koskevat toimiston paikallista versiota.
Työntekijän alkuperäinen on avattavissa erikseen.
Sovella nykyisiä [UI-periaatteita](../../design/ui-principles.md).

| Osa | Sovittu sisältö ja muokkausraja |
| --- | --- |
| Raportin nimi | Muokattava tekstikenttä; nimi säilyy pakollisena tallennuksessa. |
| Kohde | Kohteen nimi ja työosoite omissa kentissään; vähintään toinen tarvitaan. |
| Taloyhtiö / isännöintitoimisto | Vapaaehtoinen muokattava tekstikenttä. |
| Päiväkohtaiset kirjaukset | Avattavat kirjaukset: päivä, työn kuvaus ja tunnit. Kirjauksia voi korjata, lisätä ja poistaa toimiston versiosta. |
| Tarvikkeet | Kirjauksen tarvikerivit: nimike, määrä ja yksikkö sekä oma yksikkö. Annettu tarvikerivi tarvitsee nämä tiedot. Rivejä voi lisätä, korjata ja poistaa. |
| Työntekijän viesti | Alkuperäinen teksti lukutilassa. Viestin puuttuminen kerrotaan lyhyesti. |
| Toimiston lisätiedot | Vapaaehtoinen monirivinen kenttä. Katselu ja muokkaus käyttävät samaa paikallista lisätietoa. Kentän tyhjennys ei muuta työntekijän viestiä. |
| Yhteenveto | Näkyvän version tuntisumma ja tarvike-erittely johdetaan riveistä, myös muokkauksen aikana. Yhteenvetoa ei muokata erikseen. |
| Käsittelytila | Näytetään erillään tallennustilasta. Käsitellyksi merkitseminen ja palauttaminen käsittelemättömäksi ovat raportin katselun erillisiä toimintoja. |

Tunnit ja määrät syötetään samoilla pilkku-/pistesäännöillä ja yksiköillä
kuin [raportin tietomallissa](#ensimmäisen-raportin-sisältö).
Puuttuvaa tuntiarvoa ei muuteta nollaksi. Raporttitunniste, varmennettu
lähettäjä ja pilven vastaanottoaika eivät ole muokattavia kenttiä.
Alkuperäistä viestiä tai tunnistetietoja ei voi muuttaa myöskään suoralla
paikallisella API-pyynnöllä.

Työntekijän viesti ja toimiston lisätiedot näytetään tavallisena tekstinä,
ja rivinvaihdot säilytetään. Niitä ei lisätä automaattisesti laskun tekstiin.
Pelkkää lisätietoa varten ei tarvitse lisätä työ- tai tarvikerivejä.
Kenttäjako sekä [pituus- ja lukuarvorajat](validation-and-limits.md) on hyväksytty.
Sovittavaksi jää rivien poistamisen käyttövarmistus. Poisto koskee vain toimiston
versiota ja tulee pysyväksi onnistuneessa paikallisessa tallennuksessa.

### Automaattitallennus ja poistuminen

**Hyväksytty 16.11.2026.** Toimiston muutokset tallentuvat
automaattisesti. Takaisin säilyttää jo vahvistetut tallennukset;
hylkäys koskee vain tallentamattomia muutoksia. Alla oleva käyttökäytös
sekä raportin [tallennuksen vähimmäisehdot](#työversion-tallennusehdot)
on sovittu. [Paikallisen API:n käyttötapausjako](local-api.md) on myös hyväksytty:
erilliset sisältö-, lisätieto- ja käsittelytilatallennukset sekä tuloksen selvitys.
[Hyväksytty sisältötallennuksen malli](content-save.md) tarkentaa rivitunnisteet,
pyynnön, kuittauksen ja kadonneen vastauksen käsittelyn.
[Kohdan 5 hyväksytty sopimus](desktop-views-and-lifecycle.md) omistaa ajastuksen,
tallennusversioiden, virheistä palautumisen ja desktop-elinkaaren
suunnittelukytkennän. Toteutus ja näyttö ovat vielä tekemättä.

[Laskuluonnoksen nykyinen automaattitallennus](../../../apps/web/src/features/invoicing/hooks/useInvoiceDraftAutosave.ts)
käynnistyy kelvolliselle muuttuneelle lomakkeelle 1,8 sekunnin
kirjoitustauon jälkeen. Sama viive on lähtöehdotus työraportille;
tarkka ajastus keskitetään Work Reportsin omaan toteutukseen.
Laskutuksen hook ja tallennussäännöt pysyvät laskutusfeaturen sisäisinä.

Sovittu käyttö:

- Pelkkä raportin avaaminen ei kirjoita tietoja eikä luo työversiota.
  Muutos käynnistää automaattitallennuksen kirjoitustauon jälkeen.
  Toimiston lisätiedot tallentuvat saman raportin paikallisiin tietoihin.
  Sisältökorjaukset tallentuvat sen paikalliseen työversioon.
  Alkuperäinen raportti, sen tunniste ja käsittelytila säilyvät;
  pilveen ei lähetetä näitä muutoksia.
- Tallennus käyttää hyväksyttyjä paikallisia vähimmäisehtoja.
  Virheellinen välisyöte, kuten kesken kirjoitettu tuntimäärä, säilyy
  näkymässä ja estää kyseisen tallennuksen. Viimeksi tallennettu tieto
  säilyy kannassa. Käyttäjä näkee eston ja virheen kentän yhteydessä.
  Pelkkää lisätietokenttää tallennettaessa ei lähetetä muuta raporttia
  korvaavaa sisältöä; backend tarkistaa silti yritysrajan, oikeuden
  sekä kentän tyypin ja sovitut rajat.
- Muutokset odottavat tallennusta, tallennus on käynnissä ja
  **Tallennettu** erotetaan palautteessa. Tallennettu näytetään vasta,
  kun paikallinen backend on vahvistanut viimeisimmät muutokset.
  Teknisessä virheessä tiedot säilyvät näkymässä ja näytetään turvallinen
  palaute. Hyväksytty [selvitysmalli](receipt-retention-and-limits.md#selvityksen-aikaraja-ja-uusinta)
  erottaa epäselvän tuloksen **Tarkista tallennus** -toiminnon ja turvalliseksi
  varmistetun uuden yrityksen. [Hyväksytty tallennusvirheiden käsittely](local-responses-and-save-errors.md)
  tarkentaa viestit, kenttäpalautteen ja toimintojen ehdot. Myös [sisältötallennuksen tarkat vastausrakenteet ja virhekoodit](local-response-contract.md)
  sekä lisätietojen ja käsittelymerkinnän laajennus on hyväksytty.
- Käynnissä on enintään yksi samaan muokattavaan tietoon kohdistuva
  tallennus kerrallaan. Sen aikana tehdyt uudemmat muutokset odottavat
  seuraavaa tallennusta. Vanha vastaus ei korvaa uusia syötteitä eikä
  merkitse niitä tallennetuiksi. Epäselvä tallennustulos selvitetään
  ennen korvaavaa yritystä; verkkopyynnön keskeytys ei todista,
  että paikallinen kirjoitus peruuntui.
- Muokkauksesta poistutaan **Takaisin raporttiin** ja katselusta
  **Takaisin työraportteihin**. Automaattitallennus pitää nykyisen
  näkymän auki. Takaisin ei kumoa jo tallennettuja muutoksia.
  Kun viimeisimmät muutokset on vahvistettu, poistuminen ei tarvitse
  erillistä kysymystä.
- Jos poistuttaessa on tallentamattomia kelvollisia muutoksia,
  käynnistä niiden tallennus heti viivettä odottamatta ja odota
  vahvistus ennen poistumista. Virheellinen syöte tai tallennusvirhe
  pitää näkymän auki: käyttäjä voi jatkaa korjaamista tai valita
  **Hylkää tallentamattomat muutokset**. Hylkäys palauttaa viimeksi
  vahvistetun sisällön; se ei palauta muokkauksen aloitushetkeä eikä
  työntekijän alkuperäistä. Käynnissä olevan tai tulokseltaan epäselvän
  tallennuksen hylkäystä ei luvata ennen tuloksen selvittämistä.
- Alkuperäisen katselu ei hylkää syötteitä. Sama poistumissuoja koskee
  hallittua navigointia. Sovelluksen sulkuun ja yritystyötilan vaihtoon
  kytkeytyminen, vanhojen ajastimien mitätöinti ja tallennuksen
  vanhentumissuoja todennetaan nykyisen desktop-elinkaaren kanssa.
  Toisen työtilan tietoja ei näytetä eikä tallenneta uuteen työtilaan.
- Näppäimistökäyttö, fokus sekä odotus-, tallennus- ja virhepalautteen
  saavutettavuus kuuluvat hyväksyntään. Noudata
  [toimintopalautteen yhteistä sopimusta](../ui-design-system-roadmap.md):
  viiveen odotus ei ole sama tila kuin käynnissä oleva kirjoitus.

Jo automaattisesti tallennetun sisältömuutoksen kumoaminen tarkoittaa
uutta korjausta. Täysi kumoa- tai revisiohistoria vaatii erillisen
suunnittelupäätöksen. Tallentamattoman välisyötteen
säilymistä kaatumisen yli ei luvata ilman paikallista luonnostallennusta.
Tallennetut lisätiedot ja työversio kuuluvat työtilan varmuuskopioon.

### PDF ja tulostus

**PDF:n sisältö, käyttöpolku ja toteutuslinja hyväksytty 16.11.2026.**
Raportin PDF on toimiston omaan käyttöön. Kaikki raportin tekstit otetaan
mukaan, myös työntekijän viesti ja Toimiston lisätiedot.
[PDF- ja tulostussuunnitelma](pdf-and-print.md) omistaa hyväksytyn
sisältöversion, tallennuksen varmistamisen, PDFKit-adapterin,
Electron-esikatselun ja tiedostoviennin vastuut.
Tarkat HTTP-/IPC-sopimukset, resurssirajat ja vientikirjoitus ovat vielä avoimia.
PDF-polusta ei ole toteutusta tai ajonaikaista näyttöä.

### Pilvihaku ja käyttäjäpalaute

Toimiston pilvikirjautuminen käyttää sovittua
[Google-kirjautumista Firebase Authin kautta](cloud-relay.md#sovittu-kirjautuminen-ja-pilvioikeudet).
Tilin pitää olla hyväksytty [suljetussa rekisteröitymisessä](cloud-relay.md#suljettu-rekisteröityminen).
Paikallinen lista ja raportin avaaminen eivät tarvitse voimassa
olevaa pilvi-istuntoa. Pilvihaku tarvitsee toimiston oikeuden ja
vahvistetun yritystyötilasidonnan. Laitteella säilyvä istunto on sovittu.
Kirjautumisnäkymän sijainti ja istunnon tekninen elinkaari täsmennetään
alla olevan ehdotuksen pohjalta.

**Hae raportit** käynnistää pilvihaun ja paikallisen tuonnin.
Haun aikana lista säilyy näkyvissä, toiminto näyttää odotustilan ja
rinnakkainen käynnistys estetään. **Hyväksytty 16.11.2026:** haun aikana
näytetään päivittyvä uusien, varmasti tallennettujen raporttien määrä.
Esimerkiksi ”Haetaan raportteja… 3 uutta raporttia tallennettu.”
Koko odottavan jonon määrää ei selvitetä ennakkoon.
[Määränäytön sopimus](read-api.md#haun-aikana-näkyvä-raporttimäärä)
erottaa uuden tuonnin toistosta, keskeneräisestä tallennuksesta ja
paikallisesta käsittelymerkinnästä. Onnistumisilmoitus perustuu
pysyvästi paikalliseen kantaan tallennettuihin raportteihin.
Saman sisällön uudelleenhaku ei lisää raporttia uudelleen.
Jokainen manuaalinen haku aloittaa alusta ilman pysyvää kursoria;
tämä on hyväksytty toimintatapa. Osittainen tulos erotetaan kokonaan
onnistuneesta hausta. Rajapinnan virhekoodien ja käyttäjän toimenpiteiden
[suunnitelma](read-api.md#virheet-ja-käyttäjän-seuraava-toimi) tarkentaa
hyväksyttyä yleistä palautejakoa; tarkat tekniset koodit jäävät vielä avoimiksi. Pilvihaun tekninen eräkoko on erillinen paikallisen
listan Rivejä sivulla -valinnasta.

| Tilanne | Ehdotettu palaute |
| --- | --- |
| Koko haku valmistui | Näytä uusien paikallisesti tallennettujen raporttien määrä tai ilmoitus, ettei uusia raportteja löytynyt. |
| Yhteysvirhe tai aikakatkaisu | Kerro haun keskeytymisestä ja mahdollisuudesta yrittää uudelleen. Säilytä paikalliset raportit. |
| Kirjautuminen tarvitaan | Ohjaa pilvikirjautumiseen. Paikallinen lukeminen jatkuu. |
| Käyttöoikeus tai yritystyötilan sidonta puuttuu | Kerro haun estymisestä. Uusi kirjautuminen ei yksin lupaa korjata oikeus- tai sidontaongelmaa. |
| Tuntematon raporttiversio, virheellinen sisältö tai sisältöristiriita | Kerro, ettei kyseistä raporttia voitu tuoda. Jo tallennettua alkuperäistä raporttia ei korvata. |
| Vain osa hausta valmistui | Kerro tallennettu määrä ja haun keskeneräisyys. Älä ilmoita koko haun onnistuneen. |

Työtilan vaihdon, sulun tai palautuksen vaikutus käynnissä olevaan
hakuun täsmennetään vastaanoton elinkaarisopimuksessa. Toisen työtilan
raportteja tai hakupalautetta ei saa näyttää uudessa työtilassa.

### Google-kirjautuminen ja istunnon säilytys

[Desktopin pilvi-istunnon tarkennus](desktop-cloud-session.md) kuvaa
kirjautumiskokeen vaiheet, tokenien elinkaaren ja puuttuvan näytön.
[Desktopin ensiversion suojaus](app-check.md#desktopin-hyväksytty-ensiversio)
on hyväksytty: Google/Firebase-istunto ja toimiston rajattu luku,
oma laitetodiste myöhemmin. OAuth-kulun toimivuus on vielä todennettava.

Toteutusehdotus käyttää nykyistä Electron mainin luottamusrajaa.
**Kirjaudu Googlella** avaa järjestelmäselaimen rajatun kirjautumis-
sovittimen kautta. Ehdotettu OAuth-kulku käyttää PKCE:tä, pyynnön ja
vastauksen sidontaa sekä kertakäyttöistä paluukanavaa. Googlen
kirjautumisvastauksen vaihto Firebase-istunnoksi todennetaan erillisessä
kokeessa valitulla OAuth-asiakkaalla ennen rajapinnan lukitsemista.
[Google Desktop OAuth](https://developers.google.com/identity/protocols/oauth2/native-app) ·
[Firebase OAuth -kirjautumisrajapinta](https://firebase.google.com/docs/reference/rest/auth#section-sign-in-with-oauth-credential)

Pysyvä Firebase refresh token suojataan Electron mainin
safeStorage-sovittimella. Se sidotaan Firebase-projektiin, hyväksyttyyn
UID:hen, pilviyritykseen ja paikalliseen työtilaan. Lyhytikäinen ID-token
pidetään yksityisessä muistissa ja välitetään tarvittaessa backendille
rajatulla yksityisellä portilla. Renderer saa vain turvallisen
kirjautumistilan. Tokenit eivät kulje selaimen tallennukseen,
raporttitietokantaan, lokiin tai business-varmuuskopioon.
[Nykyinen secret store -raja](../../decisions/ADR-0007-local-desktop-shell-and-session-bootstrap.md#local-secret-store--tarkennus-1572026)

Istuntoa ei palauteta käyttöön toisen työtilan, tunnuksen tai vanhentuneen
operaation perusteella. Sovi kesken olevan tokenin uusimisen ja haun
mitätöinti työtilaa vaihdettaessa tai uloskirjauduttaessa.
Uloskirjautumisen paikallinen tunnuksen poisto ja kaikkien laitteiden
istuntojen peruminen ovat eri toimenpiteitä.
[Hyväksytyssä ensiversiossa](app-check.md#desktopin-hyväksytty-ensiversio)
toimiston luku ei vaadi App Checkiä. Androidin suojaus säilyy erillisenä.

### Desktopin jäljellä oleva toteutussuunnittelu

**Tilanne 17.11.2026.** Desktopin käyttötapa ja perusrakenne on sovittu:
listan ryhmät, haku ja lajittelu; muokkauskentät ja automaattitallennus;
Takaisin, hylkäys ja alkuperäisen katselu; neliosainen tietomalli sekä
moduulien vastuut. Myös vastaanoton perusmalli, paikalliset luku- ja
tallennusvastaukset, revisiot, kuittaukset, rajat ja virhepalaute on hyväksytty.
PDF:n sisältö, käyttöpolku ja tekninen vastuunjako on hyväksytty.
Myös [kohdan 6 PDF-sopimus](pdf-preview-contract.md) on hyväksytty.
Voimassa olevan 27.11.2026 tarkennuksen mukaan PDF muodostuu vain Avaa PDF
-painalluksesta ja esikatselu toimii vain muistissa. Ei pysyvää PDF-arkistoa
tai automaattista kopiota laskujen arkistokansioon.
Näitä päätöksiä ei avata uudelleen pelkän teknisen tarkennuksen vuoksi.

[SQLite-/palautussuunnitelma](desktop-storage-and-recovery.md) on nyt
hyväksytty kohdassa 4, myös puuttuva työversion päivä.
[Näkymien ja elinkaaren hyväksytty kohdan 5 sopimus](desktop-views-and-lifecycle.md)
kokoaa jäljellä olevan UI-/runtime-kytkennän.

Jäljellä on toteutussopimusten viimeistely ja myöhemmin niiden toimivuuden
todentaminen. Hyväksytty suunnitelma ei tarkoita valmista tietokantaskeemaa,
sovelluskoodia tai toimivaksi todistettua pilvikytkentää.
[Diagnostiikka ja testit](quality-and-testing.md) tehdään kunkin
toteutuspalan rinnalla.

| Aihe | Vielä ratkaistava asia | Tarvitaan ennen |
| --- | --- | --- |
| Moduulin vastuu ja lähtöpohja | Täsmennä hyväksytyn kerrosjaon kansiot ja alueohjeet. Tarkista ensimmäisen muutoksen polut [0.3.2-lähtöpohjasta](README.md#ehdotettu-etenemisjärjestys). | Ensimmäistä paikallista toteutuspalaa. |
| Paikallinen tieto ja API | Viimeistele neljän tieto-osan, auditin ja kuittausten taulukentät, suhteet, indeksit, migraatio ja yritysrajaus. Sovita hyväksytyt luku-/tallennussopimukset adaptereihin; täsmennä jäljellä olevat reitit ja valinnaisten kenttien muodot. Ratkaise suomalaisen haun/lajittelun toteutus ja kapasiteettirajat. | Tietomallin ja paikallisen API:n toteutusta. |
| Tallennus ja desktopin elinkaari | Kytke hyväksytty autosave-, revisio- ja kuittausmalli navigointiin, sulkuun, työtilan vaihtoon ja palautukseen. Täsmennä ajastus, vanhan kirjoituksen lopullinen sulkeminen ja kuittausten pysyvä toteutus. Eri tieto-osien tallennukset eivät ylikirjoita toisiaan. | Muokkauksen toteutusta ja hyväksyntää. |
| Jäljellä olevat käyttövalinnat | Viimeistele listan sarakkeet ja ohjainten sijoittelu, version merkintöjen ulkoasu sekä työ- ja tarvikerivin poistovarmistus. Tekstihaku, lajittelu ja alkuperäisen katselun toimintamalli on jo hyväksytty. Sovi pysäyttävän vastaanottovirheen selvitysmenettely. | Kyseistä näkymää tai virhepolkua. |
| PDF ja tulostus | Noudata [voimassa olevaa PDF-sopimusta](pdf-preview-contract.md): HTTP/IPC, revisiot, rajattu muistiesikatselu, virhepalaute ja ennallaan säilyvä no-overwrite-vienti. Todista esikatselu ja writer erikseen. Fonttityö on pysyvän Unicode-fonttivalinnan ja lisenssin katselmointi ilman fonttimuutosta; käyttöönottopolitiikka käsitellään erikseen. | Kunkin PDF-polun hyväksyntää. |
| Pilvestä vastaanoton sopimus | Vastaanoton, hakuvastauksen ja sivutuksen perusmalli sekä haun turvarajat ja pysäytysmalli on hyväksytty. Viimeistele [hakusopimuksen](read-api.md) kursorisuojaus ja alkuperäisen vertailu; [tilakysely ja tulossäilytys](local-api.md#hyväksytty-tilakysely-ja-näkymän-elinkaari) sekä [tarkat operaatiovastaukset](local-fetch-contract.md) on hyväksytty. Myös [päättämisen lisävirhe ja odotusrajat](fetch-finalization.md) on hyväksytty. [Käynnistysluvan elinkaari](fetch-start-admission.md) on hyväksytty. [Sivutuksen tarkennuksessa](cloud-read-integrity.md) käytös ja rajattu lukeminen on hyväksytty, ja tarkka alkuperäisvertailu on ehdotus. Todista hyväksyttyjen rajojen ja keskeytyksen runtime-kytkentä. | Vastaanottokokeen sopimusta ja oikeaa pilvikytkentää. |
| Kirjautuminen ja pilven suojaus | Todista Google-kirjautumisen vaihto Firebase-istunnoksi ja hyväksytty toimiston luku ilman omaa laitetodistetta rajatussa kokeessa. Sovi tokenien suojaus, uusiminen/peruminen, paikallisen työtilan pilviyrityssidonta ja toimiston oikeuksien tarkistus. | Oikeaa pilvikäyttöä; paikallinen synteettinen koe voi edetä rinnalla. |
| Varmuuskopio, jäljitettävyys ja hyväksyntä | Täsmennä palautuksen eheystarkistukset, audit-tapahtumat, oikeuksien nimet ja turvalliset diagnostiikkaprojektiot. Nimeä toteutuspalojen testit, paketoitu Windowsin backup → restore → restart -ketju sekä nykyisen laskutuksen regressiotarkistus. | Pysyvän tallennuksen toteutussuunnitelmaa ja muutoksen hyväksyntää. |

Paikallisen moduulin vastuu ja tallennusmallin perusrakenne on
hyväksytty [tietomallisuunnitelmassa](local-data-and-module.md).
Jatka [paikallisen API:n hyväksytystä käyttötapausjaosta ja teknisistä ehdotuksista](local-api.md), joka soveltaa
[hyväksyttyä vastaanottomallia](reception.md). Näistä rajataan myöhemmin ensimmäinen toteutuspala: tuonti, lista, avaus ja
uudelleenavaus samalla raporttitunnisteella. Muokkaus, automaattitallennus
ja käsittelymerkintä saavat seuraavan rajatun palan; ne kuuluvat edelleen
ensimmäiseen toimitukseen. Desktopin kirjautumis- ja lukurajauskoe sekä
Androidin App Check -koe kannattaa käynnistää rinnalla ennen pilvikytkentää.

Kuittikuvat, valmis kohdelista, laskun muodostus ja kahden koneen
synkronointi säilyvät myöhempinä laajennuksina. Niiden toteutusta
ei tarvita ensimmäisen raporttiketjun valmistumiseen.

### Ensimmäinen desktop-koe ja avoimet käyttöpäätökset

Todista vastaanoton kautta paikalliseen kantaan tallennettava
monipäiväinen esimerkkiraportti ja pelkkä toimistoviesti. Kokeessa
pilvilukuportti voi palauttaa synteettisen vastauksen. Näin voidaan
tarkistaa listaus, avaus, uudelleenkäynnistys, uusintahaku ja
sisältöristiriita ennen oikeaa pilvikytkentää. Koe ei todista
pilvikirjautumisen tai pilven käyttöoikeuksien toimivuutta.

Muokkausmahdollisuus ja manuaalinen käsittelymerkintä on hyväksytty.
Keskeneräisen työversion tallennuksen vähimmäisehdot on hyväksytty.
Listan laskutusnäkymää vastaava ulkoasu, neljä lajitteluvaihtoehtoa,
rivimäärävalinta ja oletusryhmitys Käsittelemättömät / Käsitellyt on
hyväksytty. Myös [muokkausnäkymän kentät](#muokkausnäkymän-kentät)
ja [automaattitallennuksen sekä poistumisen käyttö](#automaattitallennus-ja-poistuminen)
on hyväksytty. Jäljellä olevat rajaukset on koottu
[desktopin toteutussuunnitteluun](#desktopin-jäljellä-oleva-toteutussuunnittelu).
Työntekijän viestin säilyttäminen ja erillinen Toimiston lisätiedot
-kenttä ovat hyväksyttyjä. Laskutusliitos säilyy myöhempänä kokonaisuutena.

Todista muokkauksen ja käsittelymerkinnän sopimus synteettisellä
ketjulla: tuo raportti, korjaa työversiota, merkitse käsitellyksi, hae
uudelleen, käsittele ristiriitainen pilvivastaus ja käynnistä sovellus
uudelleen. Alkuperäinen, tallennettu työversio ja käsittelytila säilyvät.
Todista lisäksi tallentamattomien muutosten hylkäys, tallennusvirhe,
vanhentuneen tallennuksen esto sekä väärän työtilan luku- ja kirjoitusesto.
Palautuksessa
todennetaan varmuuskopiohetken kaikkien neljän tieto-osan säilyminen,
mukaan lukien toimiston lisätiedot. Todista erikseen, että pelkän
lisätietokentän tallennus, tyhjennys ja tallentamattoman muutoksen
hylkäys eivät muuta työntekijän viestiä. Myös suora alkuperäisen viestin muutosyritys torjutaan
paikallisessa backendissä.

Todista myös nimi- ja kohdetiedoilla tallennettava keskeneräinen
työversio ilman kirjauksia tai toimiston lisätietoja. Tyhjä nimi,
puuttuva kohde, virheellinen annettu tuntiarvo ja vajaa tarvikerivi
estävät tallennuksen. Sama tallennusraja tarkistetaan suoraan
paikallisen API:n kautta. Mobiilin ja pilven lähetysvalidointi säilyttää
aiemmat vaatimuksensa. Listan tarkistukset kattavat työversion ja
käsittelytilan erottamisen, molempien ryhmien oletusnäkyvyyden ja
järjestyksen, paikallisen haun sekä tilamuutoksen onnistumisen ja
epäonnistumisen. Todista neljä ryhmän sisäistä lajittelua ennen
sivutusta, rivimäärävalinnat 5 / 20 / 50 / 100, oletus 20 ja paluu
ensimmäiselle sivulle valintaa muutettaessa. Suodatus ja tyhjien ryhmien
esitystapa todennetaan hyväksytyn listamallin mukaan.

Todista sovittu automaattitallennus: lisätiedon tallennus ilman uutta
raporttia tai alkuperäisen kopiointia,
sisältökorjauksen tallennus samaan raporttiin, kelvollinen ja virheellinen
välisyöte sekä poistuminen ennen viiveen päättymistä. Todista myös
muokkaus käynnissä olevan tallennuksen aikana, kadonnut tallennusvastaus,
turvallinen uusintayritys ja jo tallennetun tiedon säilyminen hylättäessä
vain tallentamattomat muutokset. Avaaminen yksin ei käynnistä kirjoitusta.

Noudata [UI-periaatteita](../../design/ui-principles.md) ja
[virhepalautteen sopimusta](../error-handling-principles.md).
Näkymän tarkka asettelu ja uusien tietojen esitystapa viimeistellään
hyväksytyn toimintamallin pohjalta.

## Desktopin rakenne-ehdotus

Alla olevat vastuut kytketään nykyisiin kerroksiin. Ne eivät edellytä
uutta erikseen ylläpidettävää pilvipalvelinta. Pilvihaku käyttää
Cloud Functions -rajapintaa.

| Vastuu | Rajattu tehtävä |
| --- | --- |
| Käyttöliittymä ja API-client | Paikallinen lista, raportin ja alkuperäisen avaus, työversion muokkaus, manuaalinen käsittelymerkintä, kirjautumisen aloitus ja turvallinen palaute. |
| Kirjautumis- ja istuntosovitin | Google-kirjautuminen, suojattu Firebase-istunto ja tokenin uusiminen nykyisen main/backend-luottamusrajan sisällä. |
| Pilvilukuadapteri | Vain sovitut HTTPS-operaatiot kiinteään Functions-palveluun ja hyväksytyn suojausmallin tokenit. |
| Work Reports -käyttötapaukset ja SQLite-adapterit | Vastauksen validointi, yritystyötilaan sidottu tuonti, toistonesto, listaus ja avaus sekä erilliset paikallisen työversion ja käsittelymerkinnän tallennukset. |

Pilvivastauksen tietoraja tarkennetaan toteutussopimuksessa:

- Työntekijän alkuperäinen raporttisisältö säilytetään muuttumattomana.
- Palvelimen muodostamat vastaanotto- ja tekijätiedot pidetään
  erillään työntekijän kirjoittamasta sisällöstä. Kenttäehdotuksia ovat
  pilven vastaanottoaika ja varmennettu lähettäjän UID.
- Paikallinen työversio, käsittelymerkintä, tuontiaika ja työtilasidonta
  kuuluvat desktopille. Työversio ja alkuperäinen erotetaan tallennuksessa.
  Pilven yritys ja paikallinen yritys yhdistetään vahvistetulla sidonnalla.
- Pysyvä raporttitunniste yhdistää nämä osat. Johdettu yhteenveto
  lasketaan raportin riveistä. Myöhemmät liitteet ja laskutuksen
  lähdeviitteet liittyvät samaan raporttiin omien sopimustensa kautta.

| Ehdotettu sijainti | Vastuu |
| --- | --- |
| `apps/backend/src/modules/workReports/` | `domain/`, `application/`, `ports/`, `infrastructure/` ja `http/`; [tarkentava kansio- ja tietomalliehdotus](local-data-and-module.md#ehdotettu-rakenne) omistaa yksityiskohdat. |
| `apps/backend/src/composition/workReportsComposition.ts` | Moduulin kytkentä runtimeen, SQLiteen ja yksityiseen pilvilukuporttiin. |
| `apps/backend/src/database/migrations/` | Uusi numeroitu työraporttien SQLite-migraatio. |
| `packages/api-client/src/workReports/` | Desktopin React-näkymän paikallinen API-sopimus. |
| `apps/web/src/features/workReports/` | Raporttien haku, lista, avaus, alkuperäisen lukutila, paikallinen muokkaus, käsittelymerkintä ja käyttäjäpalaute. |

Frontendin tarkempi kansio- ja vastuunjako sekä Electronin kytkennät
ovat [frontend- ja desktop-ehdotuksessa](frontend-and-desktop.md).
Tokenien, oikeuksien ja muiden suojausten rinnakkaiset vastuut on koottu
[laatusuunnitelmaan](quality-and-testing.md#turvallisuusrajat-ja-niiden-todentaminen).

### Vastaanoton kulku

1. **Hae raportit** kutsuu paikallista tuontitoimintoa API-clientin
   kautta. Tuonti kirjoittaa SQLiteen, joten paikallinen reitti on
   `POST`. Lista ja avaus ovat paikallisia `GET`-reittejä. Kytke
   rajatut reitit Hono-backendiin, Electronin reittisallintaan ja
   webin kehitysproxyyn. Näkymä käyttää nykyistä navigaatiota.
   Tarkista erityisesti `apps/desktop/src/main/protocolPolicy.ts` ja
   `apps/web/src/app/developmentBackendProxy.ts`.
2. Backendin pilviadapteri käyttää rajattuja HTTPS-`GET`-pyyntöjä
   ennalta määriteltyyn palveluun. Pilven yritys sidotaan aktiiviseen
   paikalliseen työtilaan erikseen vahvistetulla sidonnalla.
   Pilvitunnus kuuluu yksityiselle tunnussovittimelle ja pysyy
   käyttöliittymän ulkopuolella. Paikallinen `local-owner` säilyy omana
   identiteettinään. Paikallinen backend kuuntelee loopbackissa.
3. Haku sidotaan aloittaneeseen runtimeen, työtilaan ja pilvisidontaan.
   Sido haun aikaraja nykyiseen sulkuaikaan ja tarkista oikeus
   kirjoittaa samaan työtilaan
   juuri ennen lyhyttä SQLite-transaktiota. Verkkohaku tapahtuu ennen
   transaktiota. Määritä työtilan vaihdon, sulun ja palautuksen
   kilpailutilanteet elinkaarisopimuksen mukaan.
4. Tallenna raportti ja tarvittava tuontitieto atomisesti. Sama
   yritysrajattu raporttitunniste ja sama sisältö tuodaan kerran.
   Sisältöristiriita nostetaan käsiteltäväksi alkuperäisen säilyessä.
   Manuaalinen uudelleenhaku alusta ilman pysyvää kursoria on hyväksytty.
   Rajatun sivutuksen tarkka sopimus on [ehdotus](read-api.md).
   Uusintahaku säilyttää paikallisen työversion ja käsittelymerkinnän.
   Raportin molemmat sisällöt ja valitusta versiosta laskettu koonti
   luetaan paikallisesta kannasta myös verkotta.

Raporttien alkuperäiset sisällöt, paikalliset työversiot ja käsittelytilat
kuuluvat koko työtilan SQLite-snapshotiin.
Pilvitunnus jää varmuuskopion ulkopuolelle. Sovi migraatio, palautuksessa
tarkistettavat moduulin eheysvaatimukset ja valtuutettu uudelleenhaku
vanhan kopion palautuksen jälkeen. Erota liiketoiminta-audit,
käyttäjän siirtotila ja tekninen diagnostiikka. Tunnukset, tokenit ja
raporttien sisältö rajataan teknisten lokien ja tukipaketin ulkopuolelle.

Toimiston kirjautumistavaksi on sovittu Google-kirjautuminen Firebase
Authin kautta ja laitteella säilyvä istunto. Ennen oikean
pilvikytkennän toteutusta täsmennä kirjautumisen runtime-kytkentä,
suojatun pilvitunnuksen elinkaari, hyväksytyn lukurajauksen toteutus sekä työtilan
ja pilven yrityksen sidonta. Rajattu kirjautumis- ja suojauskoe voi
edeltää lopullista kytkentäsopimusta omalla hyväksytyllä rajauksellaan.
Paikallinen synteettinen vastaanottokoe ei edellytä valmista
pilvikirjautumista. Hyväksy kuitenkin moduulin vastuut, paikalliset
`AGENTS.md`-ohjeet ja integraatiomatriisin rivi sekä ensimmäisen
toteutuspalan sopimus ennen paikallisen moduulin toteutusta.

Lue [uuden moduulin tarkistuslista](../new-module-implementation-checklist.md),
[työtila-ADR](../../decisions/ADR-0011-local-multi-workspace-company-model.md),
[backup-inventaario](../local-backup-artifact-inventory.md) ja
[webin rakenne](../web-frontend-structure.md). Todista paikallinen tallennus
ja uudelleenavaus, työtilan vaihto kesken haun, saman raportin uudelleenhaku
ja nykyisen laskutuksen toiminta. SQLite- ja palautusmuutoksen hyväksyntään
kuuluu pääohjeen paketoitu Windows-varmistus synteettisellä työtilalla.
