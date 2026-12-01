# Työraportin PDF ja tulostus

**PDF:n sisältö, käyttöpolku ja tekninen toteutuslinja hyväksytty 16.11.2026.**
PDF on toimiston omaan käyttöön. Kaikki raportin tekstit, myös
**Työntekijän viesti** ja **Toimiston lisätiedot**, otetaan mukaan.
Niille ei tehdä oletusarvoista piilotusta tai mukaan-valintaa.
Alla oleva käyttöpolku ja vastuunjako on hyväksytty.
[Kohdan 6 tekninen sopimus](pdf-preview-contract.md) hyväksyttiin 17.11.2026:
HTTP/IPC, revisiot, resurssirajat, katselu, tulostus ja vienti vain uutena
tiedostona. Omistajan 27.11.2026 tarkennuksen mukaan PDF muodostuu vain
Avaa PDF -painalluksesta ja esikatselu toimii vain muistissa myös
tuotannossa nykyisillä oikeuksilla. Laskuarkistoon ei synny kopiota,
eikä muistiesikatselu muuta Tallenna PDF -vientisopimusta.

## Nykyinen laskutuksen vertailukohta

Lähdekoodista ja omistavista ohjeista tarkistettu 16.11.2026:

- Backendin [lasku-PDF-renderer](../../../apps/backend/src/modules/invoicing/infrastructure/pdf/approvedInvoicePdfRenderer.ts)
  muodostaa A4-PDF:n jo käytössä olevalla PDFKitillä.
  [Muodostuskäyttötapaus](../../../apps/backend/src/modules/invoicing/application/generateApprovedInvoicePdfDocument.ts)
  sitoo lasku-PDF:n täsmärevisioon ja pysyvään laskudokumenttiin.
- Webin [avaustoiminto](../../../apps/web/src/features/invoicing/approved/openApprovedInvoicePdf.ts)
  käyttää desktopissa app-kerroksen antamaa callbackia.
  [Electronin nykyinen esikatselu](../local-desktop-implementation-plan.md#laskun-pdf-esikatselu)
  avaa PDF:n rajattuun ikkunaan. Tulostus käyttää Chromiumin PDF-katselimen
  normaalia tulostustoimintoa.
- Nykyinen invoice-IPC ja URL-politiikka ovat laskukohtaisia.
  Työraportti ei voi käyttää niitä pelkällä raporttitunnisteen vaihtamisella.
  Erillistä laskun käyttäjätallennus-IPC:tä ei löytynyt.
  Katselimen mahdollisen oman tallennuspainikkeen toimintaa ei varmennettu
  ajamalla; työraportin tiedostovientiä ei oleteta sen perusteella valmiiksi.

Electronissa on myös [webContents.printToPDF](https://www.electronjs.org/docs/latest/api/web-contents#contentsprinttopdfoptions),
joka muodostaa PDF:n web-sivusta. Se on eri asia kuin EKYn nykyinen
PDFKit → PDF-katselin -polku. Hyväksytty toteutuslinja hyödyntää nykyistä PDFKit-osaamista
ja Electronin katselu-/tulostusmallia. Uutta PDF-kirjastoa ei tarvita.

## PDF:n sisältö ja käyttö

Tavalliseen raporttinäkymään tulee **Avaa PDF** -toiminto.
PDF muodostetaan vain tästä painalluksesta. Ilman painallusta PDF:ää ei
synny vastaanotossa, raporttinäkymässä, autosavessa tai varmuuskopioinnissa.
Se käyttää viimeisintä vahvistettua toimiston työversiota, jos sellainen
on olemassa; muuten alkuperäistä sisältöä. PDF sisältää:

- alkuperäisen vapaaehtoisen tekijänimen `Työntekijä:`-otsikolla raportin nimen yläpuolella
- raportin nimen, kohteen nimen ja osoitteen sekä annetun taloyhtiötekstin
- kaikki päiväkirjaukset: päivät, työn kuvaukset ja annetut tunnit
- kaikki tarvikerivit nimineen, määrineen ja yksikköineen
- näkyvästä sisältöversiosta johdetun tunti- ja tarvikeyhteenvedon
- alkuperäisen Työntekijän viestin ja erilliset Toimiston lisätiedot kokonaan
- `Versio:`- ja `Käsittelytila:`-merkinnät samalla metarivillä sekä raporttitunnisteen ja PDF:n muodostusajan.

Sadasosat esitetään käyttäjälle tunteina ja määrinä suomalaisella
desimaalipilkulla. Puuttuvaa aikaa ei esitetä kirjattuna nollana.
Työversion sisältöä ja alkuperäistä ei yhdistetä kenttäkohtaisesti;
työntekijän viesti säilyy aina alkuperäisenä.
Tämä tarkoittaa kaiken valitussa raporttiversiossa näkyvän tekstin
sisällyttämistä, ei poistettujen työversiotekstien muutoshistoriaa.

PDF on selkeä monisivuinen A4-työraportti sivunumeroineen.
Päivät ja työjakso esitetään muodossa `pp/kk/vvvv`. Muodostusaika
näyttää Suomen paikallisajan sekunteineen ja UTC-poikkeaman, jotta myös
kellonsiirron toistuva tunti erottuu. Kohteen nimi, osoite ja taloyhtiö
näytetään nimettyinä kenttinä, otsikko ja arvo samalla rivillä. Päivien
ja yhteenvedon tarvikeriveillä määrä yksikköineen on nimen oikealla
puolella. Päivän kuvaus alkaa samalla rivillä kuin `Työ:` ja ensimmäinen
tarvike samalla rivillä kuin `Tarvikkeet:`. Päivän tarvikkeet ja niiden
jatkorivit alkavat samasta nimisarakkeesta. Nimen ja määrän väliin
piirretään hento johde vain, jos sille jää riittävä tila tekstin päälle
piirtämättä. Tyhjiä kenttiä ei otsikoida. Pitkä arvo tai nimi saa jatkua
seuraaville riveille ja sivulle.
Pitkät kuvaukset ja viestit jatkuvat seuraavalle sivulle eikä niitä
lyhennetä kolmella pisteellä, leikata tai piiloteta. Yksi pitkäkin kenttä
voi jatkua usealle sivulle. Tyhjät osiot voidaan jättää pois;
viestiraportti toimii ilman työ- ja tarviketaulukoita.
Tulostepohjassa ei tarvita laskun maksupalkkia tai laskun muodostamista.

Ensimmäinen versio koskee nykyisen raportin PDF:ää.
[Alkuperäisen erillinen katselu](local-read-contract.md#alkuperäisen-erillinen-katselu)
säilyy omana muuttumattomana lukutilanaan. Erillistä alkuperäis-PDF:n
versiovalitsinta ei lisätä ensimmäiseen versioon.

## Tallennus ja yhden PDF:n sisältöhetki

**Avaa PDF** varmistaa ensin, että mukaan tulevat toimiston muutokset on
tallennettu ja niiden lopputulos tunnetaan. Kelvollinen odottava
sisältö-/lisätietomuutos tallennetaan hyväksytyllä autosave-polulla ja
kuittaus odotetaan. Virheellinen syöte, tallennusvirhe tai epäselvä tulos
pitää muokkaustilan tallessa ja estää PDF:n muodostamisen; käyttäjälle
kerrotaan, mitä on korjattava tai tarkistettava.

PDF:n valmistelun aikana uudempi syöte ei saa kadota tai tulla merkityksi
tallennetuksi aiemman kuittauksen perusteella. Valmistelu jatkuu vasta,
kun mukaan tuleva näkyvä sisältö vastaa vahvistettua versiota.
PDF-toiminto ei hylkää muutoksia eikä valitse hiljaisesti vanhaa tallennetta.

Backend lukee sisältöversion ja lisätiedot yhdestä johdonmukaisesta
paikallisesta tilasta, tarkistaa odotetut revisiot ja muodostaa rajatun
tulostussisällön. Revision vaihtuminen estää juuri pyydetyn valmistelun;
uusi versio luetaan hallitusti ennen uutta yritystä.
PDF-renderer saa valmiin sisältöobjektin eikä tee tietokantahakuja.

Yhden avauksen PDF-tavut muodostetaan kerran ja säilyvät saman
esikatselun, tulostuksen ja tiedostoviennin ajan muuttumattomina.
Esikatselun saatavuustarkistus, varsinainen lataus tai Tallenna PDF
ei saa muodostaa toista PDF:ää myöhemmin muuttuneesta raportista.
Raportin uusi PDF-avaus lukee tuoreen vahvistetun version.
PDF:n luonti, tulostus tai vienti ei muuta käsittelymerkintää,
alkuperäistä raporttia tai pilven tietoja.

## Tekniset vastuut

| Omistaja | Hyväksytty vastuu |
| --- | --- |
| Work Reports application | Oikeuden ja yritysrajan tarkistus, täsmällisen paikallisen sisältöhetken valinta ja tulostussisällön kokoaminen. |
| Work Reports PDF-adapteri | Oman A4-työraportin piirtäminen PDFKitillä, rivittäminen ja sivunvaihdot annetusta sisällöstä. |
| API-client ja web-feature | Rajattu valmistelu-/avauspyyntö, autosave-yhteensovitus ja turvallinen palaute. Ei raakaa Electron- tai tiedostorajapintaa. |
| Electron main | Tyypitetty työraportin PDF-kyvykkyys, senderin ja aktiivisen työtilan tarkistus, yhden rajatun muistipuskurin esikatselu ja käyttäjän erikseen pyytämä tiedostovienti. |
| App composition | Featurelle injektoitavat nimetyt avaus-/vientitoiminnot ja omistettujen adapterien kytkentä. |

PDF-adapterin backend-sijainti on moduulin oma `infrastructure/pdf/`
[moduulirakenteen](local-data-and-module.md#ehdotettu-rakenne) alla.
PDFKit ei leviä domainiin tai application-kerrokseen.
Laskutuksen rendererin, repositoryn tai toimituspolun sisäosia ei
importata. Mahdolliset aidosti yhteiset piirtoavut arvioidaan
[PDF-apujen nykyisen omistajuusohjeen](../pdf-and-internal-tools-planning.md#pdf-rendererin-omistajuus-ja-historiallinen-spike)
mukaan. Rajattu mainin esikatselutekniikka voidaan erottaa yhteiseksi
vasta todellisen toiston perusteella; ei yleistä dokumenttihallintaa.

Renderer saa lähettää vain tyypitetyt raportti-/versiotunnisteet;
URL, tiedostopolku, vapaa HTML, PDF-tavut ja session-todiste eivät ole sen
valittavaa privileged-inputia. Backend validoi lukuoikeuden ja yritysrajan.
Main pitää PDF-katselimen ilman Node-oikeuksia/preloadia sekä estää muun
navigoinnin, popupit ja verkkosisällön. Raporttiteksti piirretään tekstinä.
PDF:n toiminta ei tarvitse Firebasea tai ulkoisia fontti-/kuvahakuja.

## Tiedoston tallennus ja elinkaari

Käyttäjä voi tulostaa avoimen PDF:n Electronin PDF-katselimen
normaalilla tulostustoiminnolla. Erilliseksi tiedostoksi ottamista varten
tulee **Tallenna PDF** -toiminto, joka käyttää samaa jo muodostettua
PDF:ää ja mainin omistamaa käyttöjärjestelmän tallennusdialogia.
Tämä on uusi rajattu työraporttikyvykkyys, ei väite nykyisestä lasku-IPC:stä.

Main ehdottaa turvallista tiedostonimeä, esimerkiksi
`Tyoraportti-<reportId>.pdf`, ja käyttäjä valitsee kohteen dialogissa.
Raportin otsikko ei määrää tiedostopolkua. Main estää EKYn hallittujen
runtime-, yritystyötila- ja asennusjuurten käyttämisen vientikohteena,
myös alias- tai linkkipolun kautta. Dialogivalinta ei anna lupaa korvata
toisen moduulin auktoritatiivista tiedostoa.
Kohteen ja sen hakemistopolun symlink-/reparse-rajat tarkistetaan.
Kohdan 6 hyväksytty ensiversio vie vain uuteen tiedostoon;
olemassa olevaa kohdetta ei korvata. Uuden tiedoston kohdehakemisto validoidaan.
Polun tarkistuksen ja kirjoituksen välinen vaihtuminen on katettava
vientisopimuksessa, ei pelkällä aiemmalla merkkijonotarkistuksella.
Periaate vastaa [nykyistä mainin vientirajausta](../local-backup-and-restore-plan.md#backupin-muodostaminen);
backupin oma no-overwrite-sääntö ei muutu tämän PDF-viennin vuoksi.
Peruutus ei tallenna tiedostoa eikä ole raportin tallennusvirhe.
17.11. hyväksytty [kohdan 6 vientirajaus](pdf-preview-contract.md#vienti-uutena-tiedostona)
korvaa aiemman 16.11. native-vahvistetun korvausmahdollisuuden:
ensiversiossa käyttäjä valitsee uuden tiedostonimen.
Virhe tai osittainen kirjoitus ei saa näyttää onnistunutta vientiä.
Vientikirjoituksen atomisuus ja epäselvän lopputuloksen palaute
täsmennetään sen teknisessä sopimuksessa.

Main vahvistaa työtila-/runtime-sidonnan uudelleen asynkronisten vaiheiden,
myös dialogin, jälkeen ennen vientiä. Työtilan vaihto tai runtimen sulku
sulkee katselun ja mitätöi sen kyvykkyyden. Vanha vastaus tai avoimeksi
jäänyt dialogi ei saa viedä toisen työtilan raporttia.
Main säilyttää katselun muuttumattomat PDF-tavut yhdessä enintään 10 MiB:n
puskurissa, kunnes ikkuna ja resurssin omistetut käyttäjät ovat päättyneet.
[Muistiesikatselu](pdf-preview-contract.md#katselu-ja-tulostus) käyttää
erillistä ei-pysyvää `cache: false` -sessiota ja HTTP `Cache-Control: no-store`
-vastauksia. Jokainen avaus saa uuden osoitteen, ja aiempi osoite
mitätöityy sulussa. Esikatselu ei luo tiedostoa, käytä levypolkua tai
tarvitse käynnistyksen orposiivousta. Puskuriraja ei ole prosessin RSS-raja.
Laskuarkiston asetusta, sink-porttia tai retry-journalia ei käytetä eikä
sinne tehdä automaattista kopiota. Erillinen Tallenna PDF on käyttäjän oma vienti.

PDF on pyydettäessä muodostettava kopio eikä uusi
auktoritatiivinen tietokantatietue tai automaattisesti arkistoitava business-
tiedosto. Raportin alkuperäinen, työversio ja lisätiedot pysyvät SQLitessä.
Käyttäjän erikseen valitsemaan paikkaan viemä PDF ei kuulu automaattisesti
EKYn yritystyötilan varmuuskopioon. Pelkkä esikatselupuskuri ei ole backup-
aineistoa. PDF voidaan muodostaa palautetusta nykyisestä raportista;
aiempaa muuttunutta työversiota tai vanhan PDF:n täsmätavuja ei luvata palauttaa.

## Vielä täsmennettävä ja tuleva näyttö

[Hyväksytty kohdan 6 tekninen sopimus](pdf-preview-contract.md) omistaa PDF:n
HTTP-/IPC-kuoren, binäärirajan, aikabudjetin, main-puskurin, esikatselun
elinkaaren ja vientirajauksen. JSON-vastausten aiemmat rajat eivät ole
PDF-binäärin rajat. Työraportin PDF käyttää paikallisesti pakattua Source
Sans 3:a. [Fonttisopimus](pdf-preview-contract.md#elinkaari-virheet-ja-fonttikattavuus)
kuvaa hyväksytyt fontit, OFL-lisenssin, testatun merkkituen ja kattamattoman
merkin avausvirheen. Käyttöönottopolitiikka on erillinen asia. Sopimuksen
hyväksyntä ei korvaa toteutusnäyttöä.

Tuleva näyttö kattaa:

- kaiken tekstin ja alkuperäisen viestin/lisätietojen erottelun, ääkköset,
  rivinvaihdot, pitkät kentät, monisivuisuuden ja suurimman sallitun raportin
- vain Avaa PDF -laukaisimen, saman rajatun puskurin, välimuistieston sekä
  esikatselun sulun ja restartin ilman levykopiota tai vanhan osoitteen
  palautumista; ei laskuarkistokopiota tai PDF:n backup-sisällytystä.
  Välimuisti- ja restart-näyttö kerätään omalla Windows-kokeella; katselimen
  sivupiirto todetaan erikseen
- yhden muuttumattoman PDF-sisältöhetken avauksesta tiedostovientiin,
  uudet muokkaukset valmistelun aikana ja epäselvän autosaven eston
- väärän yrityksen, tunnisteen ja IPC-lähettäjän eston, navigointirajan,
  työtilan vaihdon sekä vanhan tuloksen mitätöinnin
- native-dialogin peruutuksen, suojattujen juurten ja linkkikohteiden eston,
  levy-/kohdekonfliktin ja nimetyn vientitiedoston avaamisen
- erilliset Windowsin natiivikatselimen tulostusdialogin ja sisäisen
  download/save-eston kokeet; kumpaakaan ei kuitata vientitestillä, eikä
  development-ajo korvaa paketoidun Electronin näyttöä
- yhteisen diagnostiikkaketjun turvalliset syyt ilman raporttitekstiä,
  hakutekstiä, PDF-tavuja tai käyttäjän tiedostopolkua.

Tulostusdialogin avautuminen ei todista paperin fyysistä tulostumista.
Tekninen virhe käyttää [EKYn yhteistä virhe- ja testausrakennetta](quality-and-testing.md).
PDF:n main-, preload- ja composition-muutokset sovitetaan
[0.3.2-lähtöpohjaan](README.md#ehdotettu-etenemisjärjestys) yhdessä
muiden samaa tiedostoa koskevien desktop-muutosten kanssa.
