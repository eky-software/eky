# Työraporttien paikallinen tietomalli ja moduuliraja

**Tietomalli ja moduulijako hyväksytty 16.11.2026.** Hyväksytty rakenne
erottaa muuttumattoman JSON-alkuperäisen, relaatiomuotoisen sisältötyöversion,
toimiston lisätiedot ja käsittelytilan saman raportin alle.
Work Reports omistaa raporttidokumentin ja sen toimistokäsittelyn;
[moduulin vastuudokumentti](../../modules/work-reports.md) määrittelee rajan.
Käyttömallin hyväksytyt päätökset ovat
[desktop-suunnitelmassa](module-and-desktop.md).
**SQLite-/palautustarkennukset hyväksytty kohdassa 4 17.11.2026.**
Hyväksytyt sisältö-, kuittaus- ja lukusopimukset säilyvät.
[Hyväksytty kohdan 4 sopimus](desktop-storage-and-recovery.md) omistaa taulujen,
guardien, indeksien, kapasiteetin ja palautusvalidaation tarkennuksen.
DDL, koodin täsmälliset kytkennät ja jäljellä olevat API-kentät eivät ole toteutettuja.
Vastaanoton uudet tarkennukset erotellaan
[vastaanottosuunnitelmassa](reception.md).
Tässä vaiheessa ei kirjoiteta sovelluskoodia, migraatioita tai uusia
rajapintoja eikä luoda tietokantaa.

## Lähtökohdat

Raportti säilyy yhtenä raporttina samalla tunnisteella.
Työntekijän lähettämä sisältö, vapaaehtoinen authorName ja viesti säilyvät
alkuperäisinä. Nimi luetaan alkuperäis-JSONista; se ei lisää työversion
sarake- tai muokkausoikeutta.
Toimisto voi korjata sisältöä sekä lisätä omia huomioita.
Automaattitallennus, käsittelymerkintä sekä Takaisin- ja hylkäystoiminta
noudattavat [hyväksyttyä käyttömallia](module-and-desktop.md#automaattitallennus-ja-poistuminen).
Desktop ei kirjoita näitä muutoksia pilveen.

Tiedot sijoitetaan aktiivisen yritystyötilan nykyiseen SQLite-kantaan.
Work Reports omistaa omat taulunsa; oma moduuli ei edellytä omaa
tietokantatiedostoa. Yhteinen kanta ei anna oikeutta kirjoittaa toisen
moduulin tauluihin.
[SQLite-ADR](../../decisions/ADR-0006-local-database-and-query-layer.md) ·
[Tietomallin periaatteet](../data-model-principles.md)

## Neljä tietokokonaisuutta

| Kokonaisuus | Sisältö | Milloin syntyy tai muuttuu |
| --- | --- | --- |
| Alkuperäinen raportti | Raporttitunniste, tuettu siirtomuodon versio, työntekijän lähettämä sisältö sekä erilliset varmennetut lähde- ja vastaanottotiedot. | Ensimmäisessä onnistuneessa tuonnissa. Sisältöä ei päivitetä toimiston muokkauksilla. |
| Toimiston sisältötyöversio | Raportin nimi, kohdetekstit, päiväkohtaiset kirjaukset ja tarvikkeet. | Vasta ensimmäisessä sisältökorjauksessa; myöhemmin päivitetään saman raportin työversiota. |
| Toimiston lisätiedot | Erillinen vapaa teksti. | Ensimmäisestä lisätiedosta alkaen; tallennus ei edellytä sisältötyöversion luomista. |
| Paikallinen käsittelytila | Käsittelemätön tai käsitelty sekä muutostieto. | Ensituonnissa käsittelemätön; muuttuu toimiston erillisellä toiminnolla. |

Lukija valitsee koko sisältöversion: työversio, jos sellainen on olemassa,
muuten alkuperäinen. Lisätiedot ja käsittelytila liitetään valittuun
sisältöön erikseen. Työntekijän viesti luetaan aina alkuperäisestä.

Työversion tyhjää kenttää ei täytetä automaattisesti alkuperäisellä
arvolla. Jos toimisto tyhjentää valinnaisen taloyhtiötiedon, se säilyy
tyhjänä. Versiovalinta ei siis ole kenttäkohtainen puuttuvien arvojen
korvaus alkuperäisestä.

## Hyväksytty tallennusmuoto

Valittu tallennusmuoto on **muuttumaton alkuperäissnapshot versionoituna JSONina ja
valinnainen relaatiomuotoinen sisältötyöversio**. JSON tallennetaan
SQLiteen tekstiarvona, ei erilliseksi tiedostoksi. Toimiston lisätiedot
ja käsittelytila ovat omia paikallisia tietueitaan.

Alkuperäissnapshot tarkoittaa pilven sopimuksen mukaista validoitua
raporttisisältöä. Se ei ole HTTP-vastaus tokenien ja otsakkeiden kanssa,
eikä se väitä säilyttävänsä mobiilin lähetyksen alkuperäisiä verkkotavuja.
Palvelimen varmennettu lähettäjä ja vastaanottoaika tallennetaan
erillään työntekijän kirjoittamasta sisällöstä.

| Tarkasteltu vaihtoehto | Valinta ja perustelu |
| --- | --- |
| Alkuperäinen JSON + relaatiomuotoinen työversio | Säilyttää lähetysdokumentin sellaisenaan sisällöllisesti ja antaa työversion riveille selkeät suhteet, tarkistukset ja myöhemmät lukusopimukset. Hyväksytty valinta. |
| Sekä alkuperäinen että työversio JSONina | Vähentää tauluja, mutta rivien eheys, haku ja raportointi tukeutuvat enemmän sovelluskoodiin. Ei valittu tähän suunnitelmaan. |
| Sekä alkuperäinen että työversio kokonaan relaatiotauluina | Sopii EKYn relaatiolinjaan, mutta kasvattaa muuttumattoman lähetysaineiston taulu- ja muunnosmallia. Arvioidaan, jos alkuperäisiin riveihin tarvitaan heti laajaa SQL-raportointia. |

EKYn nykyiset laskusnapshotit ovat relaatiomuotoisia.
Tämä JSON-alkuperäisen ja relaatiotyöversion yhdistelmä on Work Reportsin
oma hyväksytty tallennusvalinta, ei väite jo käytössä olevasta yhteisestä
snapshot-toteutuksesta. Nykyinen suora parametrisoitu SQL ja SQLite-ajuri
säilyvät adapterikerroksen sisällä; uutta ORM:ää ei tarvita tähän
malliin.
[Paikallinen DB-linja](../local-database-implementation-plan.md#valittu-paikallinen-db-pino)

## Taulujen vastuut

Nimet ovat ehdotuksia. SQL käyttää snake_casea ja domain/application
camelCasea nykyisen
[nimeämiskäytännön](../local-database-implementation-plan.md#nimeämiskäytäntö)
mukaisesti. Alla ei vielä määritellä lopullista DDL:ää.

| Tauluehdotus | Avain ja suhde | Omistettu tieto |
| --- | --- | --- |
| `work_reports` | Pääavain `(company_id, report_id)`. | Muuttumaton alkuperäinen JSON ja siirtoversio, varmennettu pilviympäristö/-yritys ja lähettäjä, pilven vastaanottoaika sekä ensimmäinen paikallinen tuontiaika. Alkuperäisestä johdetut listakentät ovat saman omistajan tietoa. |
| `work_report_working_copies` | Pääavain ja viite raporttiin `(company_id, report_id)`; 0 tai 1 raporttia kohti. | Otsikko, kohteen nimi/osoite/organisaatioteksti, sisältörevisio sekä muuttaja ja aika. Koko nykyisen työversion otsikko. |
| `work_report_working_entries` | Pääavain `(company_id, report_id, entry_id)`; viite työversioon yrityksen ja raportin kautta; 0–N. | Paikallinen rivitunniste, järjestys, työpäivä, kuvaus ja valinnaiset tunnin sadasosat. |
| `work_report_working_materials` | Pääavain `(company_id, report_id, material_id)`; viite `(company_id, report_id, entry_id)` kirjaukseen; 0–N kirjausta kohti. | Paikallinen tarvikerivitunniste, järjestys, nimike, määrän sadasosat ja yksikkö. |
| `work_report_office_notes` | Pääavain ja viite raporttiin `(company_id, report_id)`; 0 tai 1. | Toimiston teksti, oma revisio sekä muuttaja ja aika. Tyhjennetty tietue säilyy. |
| `work_report_local_state` | Pääavain ja viite raporttiin `(company_id, report_id)`; tasan 1. | `unhandled` / `handled`, oma revisio sekä muuttaja ja aika. Ensituonti luo tilan. |
| `work_report_mutation_receipts` | Pääavain `(company_id, report_id, mutation_id)`; viite raporttiin; 0–N. | Tallennusosa, vahvistetun toimijan sidonta, pyynnön vertailuversio ja tiiviste, lähtörevisio, tulos ja tulosrevisio sekä commit-aika. Ei pyyntötekstin kopiota. |
| `work_report_audit_events` | Yritysrajattu tapahtumatunniste ja viite `(company_id, report_id)` raporttiin; 0–N. | Rajattu liiketoimintatapahtuma: toiminto, vahvistettu toimija, aika ja tarpeellinen revisioviite. Ei täyttä raporttikopiota joka tallennuksesta. |

Kaikki lapsitiedot sidotaan samaan yritykseen ja raporttiin.
Viite-eheyden pitää sitoa myös tarvikerivi juuri oman raportin
kirjaukseen. Pelkkä irrallinen rivitunniste ei ohita yritysrajaa.

Raportin tunniste saadaan alkuperäisestä hyväksytystä raportista.
Paikallinen yritys ja pilven lähdeyritys ovat eri käsitteitä:
vastaanotto käyttää vahvistettua työtilasidontaa.
Lähdeympäristön tai yrityssidonnan vaihtuminen ei oikeuta yhdistämään
uutta aineistoa vanhaan raporttiin samalla tunnisteella.

Työversion rivit saavat pysyvät paikalliset tunnisteet ja erillisen
esitysjärjestyksen. Järjestysnumero ei ole rivin identiteetti.
Rivitunnisteiden ensiluontia ja säilyttämistä tarkentaa
[hyväksytty sisältötallennuksen malli](content-save.md#rivien-tunnisteet).
Nykyisessä mobiilin JSON-esimerkissä ei ole rivitunnisteita; tämä ehdotus
ei lisää niitä siirtomuotoon. Raporttitunniste riittää raporttiin
liitettävälle tulevalle kuvalle. Mahdollinen rivikohtainen liite- tai
synkronointiviittaus tarvitsee myöhemmin oman siirtosopimuksensa.

Työaika ja tarvikemäärät ovat kokonaislukuisia sadasosia.
Puuttuva arvo ei ole nolla. Työpäivä on kalenteripäivä, ja vastaanotto-
sekä muutosajat ovat erikseen määritellyn aikaleimasopimuksen mukaisia.
Tarkat sallittujen arvojen rajat ovat
[hyväksytyissä validointi- ja kokorajoissa](validation-and-limits.md).
Yhteenvedot johdetaan näkyvästä sisältöversiosta.

### Avainten ja suhteiden tarkennus

Ehdotuksen keskus on yritysrajattu raporttitunniste. Lapsitaulujen
yhdistelmäviitteet estävät rivin kiinnittämisen toisen yrityksen tai
raportin työversioon. Paikallinen yritys tulee edelleen backendin
vahvistetusta `ActorContext`ista. Viite-eheys täydentää jokaisen
SQL-luvun ja -kirjoituksen yritysrajausta.

- Työversio ja toimiston lisätiedot syntyvät vain sovitun muutoksen
  seurauksena. Ensituonti ei luo tyhjiä muokkauskopioita.
- Käsittelytilarivin olemassaolo varmistetaan atomisessa ensituonnissa
  ja palautuksen sisältövalidoinnissa. Lapsesta vanhempaan osoittava
  viite ei yksin takaa, että raportilla on tilarivi.
- Kirjausten järjestys yksilöidään yrityksen ja raportin sisällä;
  tarvikkeiden järjestys yrityksen, raportin ja kirjauksen sisällä.
  Rivin UUID säilyy järjestyksen vaihtuessa. Kokonaisen työversion
  vaihtaminen sovitetaan näihin rajoitteisiin yhdessä transaktiossa.
- Kuittauksen `section` ei kuulu pääavaimeen: kolme tallennusosaa
  jakavat [saman operaatiotunnisteavaruuden](local-response-contract.md#tuloskysely-ja-virheen-kohdistus).
  Saman tunnisteen käyttö eri osaan tai sisältöön hylätään.
- Kuittauksen lähtö- ja tulosrevisio ovat historiallisia arvoja.
  Niille ei tehdä viitettä vain nykyisen työversion revisioon.
  Myös koskaan luomattoman lisätiedon no-opin `null`-tulosrevisio
  säilyy hyväksytyn vastaussopimuksen mukaisena.
- Taulut eivät saa tokeni- tai refresh-token-sarakkeita. Pilven lähettäjä
  on alkuperän tieto; se ei ole paikallisen muokkauksen toimija.
- Ensiversion suhteet pysyvät Work Reportsin sisällä. Asiakkaan,
  kohteen, laskun tai kuvan taulua ei luoda eikä vaadita raportin
  tallentamista varten. Niiden tulevat liitokset käyttävät pysyvää
  yritysrajattua raporttitunnistetta ja omistavaa moduulisopimusta.

SQLite-ehdotus käyttää aikaleimoille omistavien siirtosopimusten
esitystä ja tarkkuutta: pilven vastaanottoajan mikrosekunteja ei pudoteta
millisekunneiksi listajärjestystä varten. Työpäivä säilyy päivänä.
Puuttuva tuntiarvo tallennetaan `NULL`ina; sadasosat ovat kokonaislukuja.
Valinnaisen tekstin puuttuvan ja tyhjän esityksen SQL/API-muunnos
täsmennetään kenttäkohtaisesti; kumpikaan ei käynnistä alkuperäisen
kentän käyttöä työversion tilalle.

Pääavaimet, yhdistelmäviitteet ja järjestyksen yksikäsitteisyys
kuuluvat tulevaan DDL:ään. Merkkijono-, määrä-, JSON- ja tilarajoitteet
sekä alkuperäisen muuttumattomuuden tietokantavartijat täsmennetään
samassa palassa. DDL ei korvaa domain-validointia tai palautuksen
sisältötarkistuksia. Raportin poistotoimintoa tai yleistä cascade-poistoa
ei lisätä; työversion poistuneet dokumenttirivit käsitellään hyväksytyn
kokonaistallennuksen sisällä.

Nykyinen [laskutuksen revisiomigraatio](../../../apps/backend/src/database/migrations/039_add_invoice_content_revisions.sql)
osoittaa yrityksen sisältäviä yhdistelmäviitteitä. Work Reportsin
kuittaustaulu on oma uusi toteutus, ei väite valmiista yhteisestä
tallennuskuittauspalvelusta. [Kuittaussopimus](content-save.md#kuittaustiedon-rajattu-pysyvyys)
omistaa sisällön ja [säilytyssopimus](receipt-retention-and-limits.md)
seitsemän vuorokauden säilytyksen; auditin säilytys päätetään erikseen.

### Listan lukumalli

Listan tarvitsemat alkuperäisen nimi- ja kohdetiedot voidaan poimia
snapshotista indeksoitaviksi sarakkeiksi ensimmäisessä tuonnissa.
Ne ovat alkuperäisestä johdettuja hakutietoja, eivät toinen muokattava
raportti. Ehdotus on poimia nimi, kohteen nimi, osoite ja organisaatioteksti.
Tarkka sarake- ja indeksivalinta tehdään hyväksytyn
[listan hakusopimuksen](local-list-query.md) mukaan.

Työversion olemassaolo ratkaisee, kumman version nimi- ja kohdetiedot
näkyvät haussa ja lajittelussa. Johdettujen tietojen vastaavuus
alkuperäiseen tarkistetaan tuonnissa ja palautuksessa. Täyttä
alkuperäisen tai työversion rinnakkaista muokattavaa JSON-kopiota ei
ylläpidetä relaatiotyöversion lisäksi.

## Automaattitallennuksen tietoraja

Sisältö, lisätiedot ja käsittelytila ovat erillisiä tallennuskäyttötapauksia.
Lisätiedon tallennus ei lähetä tai korvaa sisältörivejä eikä tilaa.
Sisältökorjaus ei kirjoita työntekijän viestiä tai toimiston lisätietoja.
Käsitellyksi merkitseminen ei tallenna lomakkeen sisältöä sivuvaikutuksena.

Ehdotus on oma uusi tekninen revisiontunniste jokaiselle muuttuneelle
kokonaisuudelle. Tunniste on opaque-arvo; sitä ei käytetä raportin
tunnisteena eikä muokkaushistorian järjestysnumerona.
Tuore tunniste välttää juoksevan revisionumeron uudelleenkäytön
vanhan varmuuskopion palauttamisen jälkeisessä muutoksessa.
Tallentaja ilmoittaa lukemansa odotetun revision. Backend tarkistaa sen
ja vaihtaa revision samassa transaktiossa muutoksen kanssa.
Pelkkä `updated_at` ei ole ristiriitasuoja.

- Ensimmäinen sisältökorjaus muodostaa muokattavan sisältöpohjan
  alkuperäisestä ja tallentaa otsikon sekä kaikki sen rivit atomisesti.
  Muutos, uusi revisio ja sovittu liiketoiminta-audit kuuluvat samaan
  lyhyeen transaktioon. Alkuperäistä viestiä tai varmennettua lähdetietoa
  ei kopioida
  muokattaviksi kentiksi.
- Myöhemmät sisältötallennukset päivittävät vain nykyistä työversiota.
  Uuden revision tunniste ei yksin tarkoita vanhan työversion säilyttämistä.
- Lisätietojen tyhjentäminen saa uuden revision. Tietue ja muutostiedot
  säilyvät; tyhjennys ei palauta tietoa tilaan, jossa sitä ei olisi
  koskaan muokattu.
- Vanhentunut tallennus hylätään näkyvästi; viimeisin pysyvä sisältö ja
  käyttäjän tallentamaton syöte säilyvät. Automaattista kenttien yhdistelyä
  ei oleteta.
- Kadonneen vastauksen jälkeen todellinen tallennustulos selvitetään
  ennen uusintaa. [Hyväksytty sisältötallennuksen malli](content-save.md) tarkentaa
  operaation tunnistetta ja kuittausta; aikakatkaisua ei tulkita varmasti
  tekemättömäksi kirjoitukseksi.
- Jokainen operaatio sidotaan sitä aloittaneeseen aktiiviseen työtilaan
  ja elinkaareen. Palautus tai työtilan vaihto mitätöi vanhat ajastimet
  ja kirjoitusvaltuudet; revision vertailu ei yksin korvaa tätä rajaa.

Tämä ehdotus tallentaa uusimman toimistoversion ja rajatun audit-jäljen.
Se ei lisää jokaiseen automaattitallennukseen täydellistä historiaa tai
koko muokkauskerran kumoamista. Auditin tapahtumat, luokitus ja
mahdollinen Activity-projektio sovitaan erikseen. Toimiston muutoksen
tekijä tulee paikallisen backendin vahvistamasta toimijakontekstista,
ei alkuperäisen raportin työntekijätunnuksesta.

## Vastaanotto pilvestä paikalliseen kantaan

Vastaanoton ehdotus etenee raportti kerrallaan:

1. Vahvista toimiston pilvioikeus ja aktiivisen työtilan yrityssidonta.
   Hae rajattu sivu Functions-rajapinnasta.
2. Tarkista jokaisen raportin siirtoversio, tyypit, koko, lähetyksen
   vähimmäissisältö ja varmennetut lähdetiedot ennen tallennusta.
   Paikallisen keskeneräisen työversion kevyempi validointi ei kelpaa
   alkuperäisen tuonnin tarkistukseksi. Tarkista sisältö ennen kenttiä
   poimivaa muunnosta: virheellisiä tai tuntemattomia kenttiä ei saa
   hävittää hiljaisesti mapperissa. Tuntemattomien kenttien käsittely
   määritellään siirtoversion sopimuksessa.
3. Tarkista voimassa oleva työtilasidonta ja kirjoitusvaltuus uudelleen
   juuri ennen lyhyttä paikallista transaktiota. Verkkohakua ei pidetä
   SQLite-transaktion sisällä.
4. Uusi raportti tallentuu alkuperäisenä, johdetut listatiedot muodostetaan
   ja paikallinen tila asetetaan käsittelemättömäksi samassa transaktiossa.
   Työversiota tai lisätietokopiota ei luoda pelkän tuonnin vuoksi.
5. Jo olemassa olevan raportin kohdalla vertaa alkuperäistä ja lähdetietoja.
   Sama raportti hyväksytään toistona muuttamatta työversiota, lisätietoja,
   käsittelytilaa tai ensimmäistä tuontiaikaa. Eri sisältö samalla
   tunnisteella tuottaa ristiriidan; vanhat tiedot säilyvät.
6. Kerro tulos pysyvästi tallentuneiden raporttien perusteella.
   Sivun osittainen onnistuminen ei ole koko haun onnistuminen.
   Keskeytys jättää jo vahvistetut raportit paikallisesti käytettäviksi.

Sisältövertailu tehdään määritellyn siirtoversion merkityksen mukaan.
JSON-objektin avainten järjestys tai kuljetuksen välilyönnit eivät
yksin saa tehdä ristiriitaa. Taulukoiden järjestystä, puuttuvia arvoja,
tyhjiä arvoja ja numeroita ei muunnella hiljaisesti.
Mahdollinen vertailutiiviste ja sen versionointi ovat toteutussopimuksen
osa; tiiviste ei yksin todista lähettäjän aitoutta.

Ensiversiossa haku pysähtyy ensimmäiseen virheelliseen tai ristiriitaiseen
raporttiin; jo vahvistetut tuonnit säilyvät. Tämä käyttöpäätös on hyväksytty.
Myös jokaisen manuaalisen hakukierroksen aloitus alusta ilman pysyvää
kursoria on hyväksytty. [Vastaanottosuunnitelma](reception.md) tarkentaa
vertailua ja keskeytystä; [hakusopimuksen suunnitelma](read-api.md)
määrittelee hyväksytyn vastaus-, sivutus- ja virhepalautemallin sekä
vielä avoimet tekniset tarkennukset.
Yleistä synkronointimoottoria ei tarvita tämän raporttituonnin mallintamiseen.

## Work Reports EKYn moduulina

Hyväksytty raja on **raporttidokumentti ja sen toimistokäsittely**.
Work Reports omistaa raportin alkuperäisen, paikallisen työversion,
raportin sisäiset kirjaukset, lisätiedot, käsittelytilan ja oman auditin.

[Moduulirajat](../module-boundaries.md#work-reports) ja
[työnohjauspolku](../invoicing-workflow-boundaries.md#moduulien-omistajuus-ja-keskustelu)
erottavat raportin dokumenttirivit itsenäisistä operatiivisista
työaika- ja materiaalitapahtumista. Jälkimmäiset kuuluvat suunnitelluille
Work Entries- ja Material Entries -moduuleille. Raportin tuonti ei vielä
tee palkka-, työajanseuranta-, varasto- tai laskutustapahtumaa.

Hyväksytty vastuu on kirjattu
[Work Reportsin vastuudokumenttiin](../../modules/work-reports.md) ja
[integraatiomatriisiin](../module-integration-matrix.md).
Tulevien tapahtumamoduulien käyttöönotto saa oman hallitun muunnoksen ja
lähdeviitteen, jotta sama raportti ei synnytä samoja tapahtumia kahdesti.

### Ehdotettu rakenne

Polut seuraavat nykyistä backendin moduulirakennetta. Ne ovat edelleen
tulevan toteutuksen ehdotuksia; kansioita tai koodia ei luoda tässä palassa.

| Sijainti | Vastuu |
| --- | --- |
| `apps/backend/src/modules/workReports/domain/` | Raportin ja työversion tyypit, kelpoisuus- ja tilasäännöt sekä yhteenvetojen säännöt. Ei Firebasea, SQL:ää tai Electronia. |
| `apps/backend/src/modules/workReports/application/` | Erilliset käyttötapaukset tuonnille, listalle, avaukselle, sisältökorjaukselle, lisätiedoille ja käsittelytilalle; yksi käyttötapaus per tiedosto. |
| `apps/backend/src/modules/workReports/ports/` | Käyttötapausten tarvitsemat kapeat tallennus-, luku-, pilvihaku- ja PDF-sopimukset ilman SQLite-, HTTP-, Firebase- tai Electron-tyyppejä. |
| `apps/backend/src/modules/workReports/infrastructure/` | SQLite-tallentimet ja erilliset listan/avauksen lukumallit. Pilvihaku omana adapterinaan. |
| `apps/backend/src/modules/workReports/http/` | Paikallisten pyyntöjen rajat ja muunnokset käyttötapauksille. |
| `apps/backend/src/composition/workReportsComposition.ts` | Kokoaa adapterit ja antaa kullekin käyttötapaukselle vain sen tarvitsemat portit. |
| `packages/api-client/src/workReports/` | Käyttöliittymän paikallinen HTTP-sopimus. Ei tietokantarivejä tai SQL:ää. |
| `apps/web/src/features/workReports/` | Moduulin julkinen entrypoint, lista, katselu, muokkaus ja paikallinen käyttöliittymätila. |
| `apps/backend/src/database/migrations/` | Uusi numeroitu skeemamuutos, kun tietomalli on hyväksytty ja toteutusvaihe alkaa. |

Moduulin koodijuureen suunnitellaan oma `AGENTS.md` hyväksytyn
[vastuukuvauksen](../../modules/work-reports.md) pohjalta.
Taulukon polut eivät tarkoita koodin jo olevan olemassa.

HTTP ja myöhempi agentti kutsuvat samoja käyttöoikeudet tarkistavia
käyttötapauksia. SQL jää SQLite-adapteriin, ja yhteydet muihin
moduuleihin kytketään compositionissa. Yleistä moduulirekisteriä,
event busia tai uusia yhteisiä paketteja ei tarvita ensiversion vuoksi.
[Uuden moduulin säännöt](../new-module-implementation-checklist.md)

Moduulin backend-juuren ehdotettu puu:

```text
apps/backend/src/modules/workReports/
  AGENTS.md
  domain/
  application/
  ports/
  infrastructure/
    pdf/
  http/
```

`ports/` on nykyisten Customers-, Company Settings- ja Invoicing-moduulien
mukainen sisarkansio. [Customersin composition](../../../apps/backend/src/composition/customersComposition.ts)
näyttää adapterien luonnin ja käyttötapausten rajatut riippuvuudet.
Listan ja avauksen lukijat pidetään erillisinä. Tuonnin ja kolmen
tallennusosan adapterivastuut määritellään koherenttien transaktiorajojen
mukaan; yleistä kaiken kattavaa repositorya ei rakenneta.

`infrastructure/pdf/` syntyy vasta PDF-palassa.
SQLite ja HTTPS-pilviluku ovat moduulin omia adaptereita.
Yleinen Google/Firebase-istunnon ylläpito ja tokenien suojaus jäävät
identiteetti-/runtime-vastuulle; Work Reports saa vain rajatun
valtuutetun pilvilukukyvyn.

Web-feature tarjoaa julkisen entrypointin ja käyttää tarpeen mukaan
`components/`, `form/`, `hooks/`, `list/` ja `state/`-kansioita.
Tyhjiä kansioita ei luoda ennakkoon.
[Web-rakenne](../web-frontend-structure.md#feature-kansion-sisäinen-rakenne)
ja [API-clientin ohje](../../../packages/api-client/AGENTS.md)
omistavat tarkemman jaon. API-client erottaa tarvittaessa luvut,
tallennukset, vastaanoton ja PDF:n saman `workReports/`-juuren sisällä.
[Frontendin ja Electronin tarkentava ehdotus](frontend-and-desktop.md)
omistaa näkymien, API-clientin, main/preload-kytkentöjen ja
käyttöliittymän elinkaarivastuiden suunnittelun.

Paikallisen toimistotyön domain pysyy moduulissa. Pilven ja desktopin
yhteiselle saapuvalle raporttimuodolle ja samoille puhtaille
validointisäännöille valitaan ennen pilvitoteutusta julkinen jaettava
sopimus. Nykyiset `packages/domain` ja `packages/validation` ovat
tässä lähdepohjassa tyhjiä runkoja; mahdollinen rajattu käyttöönotto
suunnitellaan erikseen. Pilvisovellus ei importtaa desktop-backendin
sisäosia. Androidin Kotlin- ja TypeScript-toteutusten vastaavuus
todennetaan versionoiduilla synteettisillä JSON-esimerkeillä.

### Yhteiset kytkentäkohdat ja laskutuksen esimerkki

Moduulin oma kansio rajaa liiketoimintavastuun. Käyttöönotto tarvitsee
myös seuraavat nimetyt yhteiset muutokset:

| Omistava alue | Tarvittava Work Reports -kytkentä |
| --- | --- |
| Backend composition ja HTTP-app | Oma composition, reitit sekä nykyinen vahvistettu konteksti ja ylläpitotilan esto. |
| Permissions ja runtime trust | Hyväksyttyjen paikallisten toimintojen eksplisiittiset oikeudet. Pilven työntekijä-/toimistoroolit eivät suoraan muuta paikallista actor-mallia. |
| Database migration ja snapshot/restore | Uusi migraatio ja moduulin rajattu sisältövalidaattori; sama yhteinen kannan elinkaari. |
| API-client ja web app | Clientin julkiset exportit, navigaatio, näkymän kytkentä ja suomenkieliset tekstit. |
| Desktop main, preload ja protokollapolitiikka | Vain tarvittavat paikalliset reitit ja myöhemmin nimetyt PDF-/kirjautumiskyvykkyydet. |
| Observability ja Diagnostics | Sovitut tapahtumat, todellinen tuotantokytkentä ja turvallinen lukuketju nykyisen [laatusuunnitelman](quality-and-testing.md) mukaan. |

Laskutuksesta seurataan valmista kerrosjakoa, käyttöliittymän käytäntöjä,
transaktioiden/auditin mallia ja yhteisiä desktopin elinkaaripalveluita.
[Laskun tallennusadapteri](../../../apps/backend/src/modules/invoicing/infrastructure/sqliteInvoiceApprovalRepository.ts)
on esimerkki adapterin omistamasta transaktiosta. Raportin alkuperäisen,
työversion ja kuittauksen säännöt toteutetaan omassa moduulissa.
Laskutuksen sisäisiä repositoryjä tai feature-komponentteja ei importata.
Nykyinen laskutus ei yksin todista uuden raporttiketjun toimintaa.

## Tulevat moduuliyhteydet

| Suunta | Mahdollinen myöhempi käyttö ja omistajuus |
| --- | --- |
| Work Reports → Invoicing | Raportin tarkistetut työt ja tarvikkeet laskuluonnoksen lähtöaineistoksi. Invoicing omistaa asiakkaan laskutuskohdistuksen, hinnat, ALV:n, laskurivit, numeroinnin ja hyväksynnän. |
| Customers / Sites ↔ Work Reports | Toimiston vahvistama asiakas- tai kohdeviite. Vapaamuotoinen kohdeteksti säilyy raportissa; tekstin samankaltaisuus ei yksin vahvista kohdistusta eikä luo asiakasta. |
| Work Orders ↔ Work Reports | Myöhemmin raportti voi viitata suunniteltuun työhön. Työraportti on mahdollinen myös ilman työmääräystä. Työmääräys ja toteutuneen työn raportti ovat eri asiakirjoja. |
| Work Reports → Reporting | Tunti-, materiaali- ja kohdekoosteita rajatusta lukusopimuksesta. Koostettaessa valitaan yksi sisältöversio; alkuperäistä ja korjattua ei lasketa kahteen kertaan. |
| Work Reports → Work Entries / Material Entries | Mahdollinen hyväksytty muunnos erillisiksi tapahtumiksi myöhemmin. Lähdeviite ja toistonesto sovitaan silloin. |
| Work Reports → Activity / Diagnostics | Harkitut, turvalliset tapahtumaprojektiot omistavien lukurajojen kautta. Raporttisisältöä ei kopioida teknisiin lokeihin. |
| Liitepalvelu ja AI-toimijat | Kuvan metatieto liittyy samaan yritysrajattuun raporttitunnisteeseen; tiedosto on erillään. AI käyttää sallittuja käyttötapauksia, ja vapaatekstit/kuvat ovat käsiteltävää aineistoa, eivät oikeuksia antavia ohjeita. |

Nuolet kuvaavat tiedon käyttösuuntaa, eivät suoraa SQL-yhteyttä tai
velvoitetta toteuttaa kaikki integraatiot nyt. Vastaanottava moduuli
käyttää sovittua kapeaa lukusopimusta tai omistajan käyttötapausta.
Kummankaan moduulin sisäistä repositorya, tauluja tai UI-komponentteja
ei oteta toisen moduulin riippuvuudeksi.

### Myöhempi laskuluonnos

Work Reports voi tarjota yhden valitun raporttiversion lähtöaineiston
yritysrajatun, käyttöoikeuden tarkistavan lukusopimuksen kautta.
Palautettava aineisto yksilöi raportin, alkuperäisen tai työversion
sekä kyseisen sisältörevision. Toimiston lisätiedot voidaan antaa
erillisenä taustatietona vain tarpeeseen ja sovituin oikeuksin.

Invoicing tallentaa oman käytetyn lähdeaineiston snapshotinsa ja
lähdeviitteensä. Pelkkä revision tunniste ei riitä vanhan sisällön
palauttamiseen, koska Work Reportsin ensiversio ei säilytä kaikkia
toimiston aiempia työversioita. Raportin myöhempi muutos ei päivitä jo
muodostettua laskua tai sen snapshotia itsestään.

Käsitelty-merkintä ei ole laskutusvaltuutus tai laskutettu-tila.
Asiakas, laskutettavat rivit, hinnat ja verot ratkaistaan Invoicingissa.
Mahdollinen osalaskutus, useita raportteja samalla laskulla,
rivitason lähdeviitteet ja kaksoislaskutuksen esto suunnitellaan
laskutusliitosta tehtäessä. Laskutus toimii edelleen myös ilman raporttia.
[Laskutuksen omistajuus](../../modules/invoicing.md) ·
[Snapshot-periaate](../invoicing-workflow-boundaries.md#snapshot-periaate)

## Migraation ja palautuksen rakenne-ehdotus

Taulut lisätään yritystyötilan nykyiseen SQLiteen yhdellä rajatulla
uudella moduulimigraatiolla, jos lopullinen skeema muodostaa yhden
eheän muutoksen. Numero valitaan hyväksytystä integraatiopohjasta
toteutushetkellä. Aiemmat SQL-migraatiot säilytetään alkuperäisinä.

Nykyinen [migraatiomanifesti](../../../apps/backend/src/database/migration/migrationManifest.ts)
vaatii katkeamattoman numerojärjestyksen ja sitoo SQL-tiedostot
tarkistussummiin. Yhteinen [schema- ja migraatiosopimus](../local-database-implementation-plan.md#migraatiomalli)
säilyy: ei moduulin omaa runneria, rinnakkaista schema-ledgeriä
tai erillistä tietokantayhteyden elinkaarta.

Moduulin rajattu sisältövalidaattori kytketään nykyiseen
snapshot-/restore-tarkastukseen luotetun schema-tarkistuksen jälkeen.
[Hyväksytty kohdan 4 sopimus](desktop-storage-and-recovery.md#sisältövalidaattori-ja-palautuksen-kytkentä)
erottaa sen Invoicingin tiedostokatalogista: Work Reports ei tuota
tekaistua tiedostoartifactia tai tyhjää laskukatalogiadapteria.
Se tarkistaa yritysrajat, lapsisuhteet, pakollisen käsittelytilan,
alkuperäisen tuetun JSON-version ja listakenttien vastaavuuden,
työversion kelpoisuuden sekä kuittausten ja auditin sallitun rakenteen.
Vanha hyväksytty varmuuskopio tarkistetaan sen todellisen
migraatioprefixin mukaan: puuttuvia työraporttitauluja ei kysellä ennen
niitä luovaa migraatiota eikä puuttuvaa nykytaulua tulkita tyhjäksi moduuliksi.
Tarkka portti ja kytkentäpolut viimeistellään ennen toteutusta.

Ensimmäinen pysyvä toteutuspala todentaa migraation, tuonnin, listan,
avauksen ja uudelleenkäynnistyksen synteettisillä raporteilla.
Muokkauspala todentaa lisäksi revisiot, atomisen rollbackin,
kuittauksen uusinnan ja rinnakkaisuuden. Palautustesti kattaa kaikki
kahdeksan taulua, myös aiempaan revisioon viittaavan kuittauksen.
Paketoitu Windowsin palautusnäyttö kuuluu samaan muutokseen
[pääohjeen](../../../AGENTS.md#backup--ja-palautusportti) mukaan.

## Varmuuskopio ja myöhempi keskustelusimulaatio

Alkuperäinen, työversio riveineen, lisätiedot, käsittelytila ja sovittu
audit sekä paikalliset tallennuskuittaukset sisältyvät työtilan SQLite-varmuuskopioon. Palautus tarkistaa
taulujen suhteet, yritysrajan, versioiden kelpoisuuden, alkuperäissnapshotin
ja sen listaprojektion vastaavuuden sekä työversion tallennusehdot.
JSONia validoidaan myös kannasta luettaessa. Vioittunutta työversiota
ei hiljaisesti korvata alkuperäisellä ja väitetä ehjäksi.

Palautus säilyttää paikallisen yrityksen identiteetin, raporttitunnisteet
ja alkuperän. Paikallista yritystunnistetta ei johdeta uuden asennuksen
tai työtilan teknisestä tunnisteesta.
[Yritysidentiteetin omistava päätös](../../decisions/ADR-0011-local-multi-workspace-company-model.md)

Pilvitokenit ja muut salaisuudet jäävät tietokannan ja business-backupin
ulkopuolelle. Tallennettu lähdeyritys tai lähettäjä ei anna pilvioikeutta:
nykyinen oikeus ja sidonta vahvistetaan ennen uudelleenhakua.
Uusintahaku pilvestä ei palauta kadonneita toimiston
korjauksia tai muistiinpanoja. Palautuksen tekninen kytkentä ja
paketoitu Windows-näyttö kuuluvat myöhempään toteutusvaiheeseen.
[Backupin sisältöraja](../local-backup-artifact-inventory.md#sqlite-database)

[Hyväksytyssä PDF-suunnitelmassa](pdf-and-print.md#tiedoston-tallennus-ja-elinkaari) raportista
muodostetaan johdettu kopio. Se ei lisää auktoritatiivista tiedostoartifactia;
esikatseluresurssi ja käyttäjän erikseen viemä PDF jäävät automaattisen
business-backupin ulkopuolelle. [PDF:n tekninen sopimus](pdf-preview-contract.md)
määrittää muistiesikatselun elinkaaren ja erillisen viennin uuteen tiedostoon.

[Koko ketjun katselmuksessa](README.md#koko-ketjun-katselmus) käytiin läpi synteettisen raportin lähetys, kadonnut kuittaus, uusintahaku, toimiston lisätieto ja sisältökorjaus sekä paikallisen aineiston palautus. Ajonaikainen näyttö kerätään toteutuksessa.

## Tämän palan avoimet päätökset

Neljän tietokokonaisuuden erottelu, JSON-alkuperäinen, relaatiotyöversio,
Work Reportsin omistajuus sekä erikseen hyväksytyt tallennus- ja
lukusopimukset säilyvät. Kahdeksan taulun avaimet ja suhteet, kenttien
esitykset sekä palautuksen kytkentämalli on hyväksytty kohdassa 4.

[Kohdan 4 sopimus](desktop-storage-and-recovery.md) ratkaisee pysyvyyden
suunnittelulinjan. Ennen toteutuspalaa siitä johdetaan katselmoitava DDL,
kytkentäpolut ja testit. Toteutuksessa viimeistellään:

- taulujen täsmälliset sarakkeet, SQL-tyypit, CHECK-/viite-/muuttumattomuusrajat
  ja järjestyksen päivitystapa sekä listahaun indeksit ja kapasiteettinäyttö
- valinnaisten sisältökenttien SQL/API-esitykset ja siirtosopimuksen
  yhteisen puhtaan koodin julkaisutapa pilvelle ja desktopille
- alkuperäisen ja tallennuspyynnön vertailumuodot, kuittausten kapasiteetti
  ja siivouksen kytkentä; hyväksyttyä kuittauksen sisältöä tai säilytysaikaa
  ei päätetä uudelleen
- auditin tarkat tapahtumat ja säilytys sekä turvalliset projektiot
- migraation integraatiopohja, historiallinen schema-yhteensopivuus,
  sisältövalidaattorin kytkentä ja elinkaaren kirjoitusvaraus.

[Vastaanotto](reception.md), [paikallinen API](local-api.md) ja
[desktopin avoimet toteutuskohdat](module-and-desktop.md#desktopin-jäljellä-oleva-toteutussuunnittelu)
omistavat muut tekniset tarkennukset. Tietomallin suunnittelu ei hyväksy
muiden moduulien tai pilven toteutusta. Koodaamiseen siirrytään vasta
erillisessä myöhemmässä vaiheessa.
