# Desktopin SQLite-rakenne ja palautus

**Kohta 4 hyväksytty 17.11.2026. Ei toteutusta.**
Hyväksyntä kattaa SQLite-/palautusmallin, taulujen ja suhteiden tarkennukset,
alkuperäisvertailun, lista-/kuittausbudjetit, auditin ja siivouksen sekä
puuttuvan päivämäärän sallimisen keskeneräisessä työversiossa.
[Hyväksytty tietomalli](local-data-and-module.md) säilyttää muuttumattoman
alkuperäisen, valinnaisen relaatiotyöversion, toimiston lisätiedot ja
käsittelytilan samassa raportissa. Tässä omistetaan hyväksytyt pysyvyyden,
listalukujen ja palautuksen suunnittelurajat. [Androidin ketju ja backup-rajaus](android-delivery.md)
on hyväksytty kohdassa 3; Androidin poissulku ei koske desktopin raportteja.

Work Reports käyttää aktiivisen yritystyötilan nykyistä SQLiteä ja
nykyistä ajuria. Moduuli ei lisää omaa tietokantaa, ORM:ää, sync-moottoria
tai backup-palvelua. Domain/application käyttää kapeita portteja;
SQL ja taulumuunnokset jäävät moduulin infrastructure-adaptereihin.
Koodia, SQL-migraatiota tai tietokantaa ei luoda tässä vaiheessa.

## Taulut ja auktoritatiiviset kentät

Kaikissa raporttitauluissa yritys tulee vahvistetusta paikallisesta
ActorContextista. Pilviyritys on erillinen alkuperätieto.
Alla olevat sarakenimet ja rajoitteet ovat hyväksytty suunnittelusopimus,
eivät ajettu DDL.

| Taulu | Pysyvät tiedot yhdistelmäavaimen lisäksi |
| --- | --- |
| `work_reports` | `company_id, report_id` pääavaimena; `report_schema_version, original_json, source_environment_id, source_cloud_company_id, submitted_by_uid, cloud_received_at, local_imported_at` sekä alkuperäisestä johdetut `original_title, original_site_name, original_site_address, original_site_organization_name`. |
| `work_report_working_copies` | `company_id, report_id`; `title, site_name, site_address, site_organization_name, revision, updated_by_actor_id, updated_at`. Enintään yksi työversio. |
| `work_report_working_entries` | `company_id, report_id, entry_id`; `position, work_date, description, work_hours_hundredths`. Viite saman yrityksen ja raportin työversioon. |
| `work_report_working_materials` | `company_id, report_id, material_id`; `entry_id, position, name, quantity_hundredths, unit`. Yhdistelmäviite juuri oman raportin kirjaukseen. |
| `work_report_office_notes` | `company_id, report_id`; `text, revision, updated_by_actor_id, updated_at`. Tietue voi puuttua; kerran luotu tyhjennetty tietue säilyy. |
| `work_report_local_state` | `company_id, report_id`; `handling_state, revision, updated_by_actor_id, updated_at`. Tasan yksi raporttia kohti. |
| `work_report_mutation_receipts` | `company_id, report_id, mutation_id`; `section, actor_id, comparison_version, request_sha256, expected_revision, outcome, result_revision, committed_at`. Kolme tallennusosaa jakavat saman avainavaruuden. |
| `work_report_audit_events` | `company_id, event_id`; `report_id, action, actor_id, occurred_at, mutation_id, previous_revision, result_revision`. Viite oman yrityksen raporttiin, ei FK:ta nykyiseen revisioon tai määräaikaiseen kuittaukseen. |

Ensiversiossa ei lisätä asiakas-, lasku-, kohde-, kuva- tai työntekijätaulua.
Raportin sisäiset rivit eivät ole itsenäisiä työaika- tai varastotapahtumia.
Myöhempi liitos käyttää pysyvää yritysrajattua reportId:tä ja omistavaa
moduulisopimusta. Hyväksytty authorName ja työntekijän viesti säilyvät
vain alkuperäisessä; ne eivät tule työversion tai toimiston lisätietojen
muokattaviksi kopioiksi.

## Kenttien esitys ja tietokantarajoitteet

- Avainosat, pakolliset arvot ja revisiot ovat nimenomaisesti NOT NULL.
  Raportti-, rivi-, mutaatio-, audit- ja revisiotunnisteet ovat kanonisia
  pieniä UUIDv4-merkkijonoja. Vahvistettu yritys-/actor-tunniste noudattaa
  oman identiteettisopimuksensa muotoa.
- Jokainen lapsiviite sisältää yrityksen ja raportin. FK-valvonta
  varmennetaan yhteyttä avattaessa. Ei yleistä cascade-poistoa:
  raportille ei ole tämän ensiversion poistokäyttötapausta.
- Alkuperäisen raporttitaulun UPDATE ja DELETE estetään luotettuun
  migraatioon kuuluvilla guard-triggereillä. Myös alkuperäinen tuontiaika,
  lähdemetadata ja johdetut listakentät ovat muuttumattomia.
  Tuonti käyttää INSERTiä, ei olemassa olevan raportin korvaavaa REPLACEa.
  BEFORE INSERT estää myös jo olemassa olevan raporttiavaimen lisäyksen,
  jotta INSERT OR REPLACE ei voi kiertää muuttumattomuutta.
- TEXT/INTEGER-varastoluokat, enumit, positiiviset määrät, pituuksien
  karkeat tavukatot ja rivijärjestys saavat nimetyt CHECK-rajat.
  Nullable-kentän sallittu puuttuminen kirjoitetaan ehtoon erikseen.
  SQLiten CHECK tai yhdistelmäpääavain eivät yksin korvaa NOT NULLia.
- Työaika on INTEGER 1–2 400 tai NULL. Tarvikemäärä on INTEGER
  1–99 999 999, ja jokainen annettu tarvikerivi sisältää kelvollisen
  nimikkeen ja yksikön. Ei REAL-arvoja tai hiljaista tyyppimuunnosta.
- Valinnaisen tekstin puuttuminen on SQL NULL ja annettu tyhjä teksti
  on tyhjä merkkijono. API poimii valinnaisen sisältökentän mukaan
  vain, jos se on annettu; NULLia ei lähetetä sisältöarvoksi.
  Listan ja avauksen kuoren erikseen hyväksytyt null-projektiot säilyvät.
- **Hyväksytty työversion päivätarkennus:** keskeneräisen työversion kirjauksen
  päivä saa puuttua (SQL NULL, API:ssa kenttä puuttuu).
  Annettu päivä on kelvollinen YYYY-MM-DD; tyhjä päiväsyöte muuntuu
  puuttuvaksi ennen lähetyspyynnön jäädytystä. Alkuperäisen jokainen
  kirjaus vaatii edelleen kelvollisen työpäivän.
- Alkuperäisen UTF-8-JSON ja tarkka sisältöversio validoidaan
  [hyväksytyllä v1-sopimuksella](android-delivery.md#yhteinen-v1-siirtosopimus).
  Raportin sisäinen ID vastaa taulun avainta ja sisäinen versio saraketta.
  Valinnainen authorName tarkistetaan hyväksytyllä 200 UTF-16-yksikön
  säännöllä myös palautuksessa. Alkuperäiseen ei lisätä paikallisia rivitunnisteita.
- Pilven vastaanottoaika säilyy sovittuna 27-merkkisenä UTC-tekstinä
  mikrosekunteineen. Paikalliset commit-/muutosajat ovat backendin
  kanonisia UTC-aikoja. Työpäivää ei muuteta vastaanottoaikaleimaksi.
- JSONin kelpoisuus, UTF-16-kenttärajat, Unicode, oikeat kalenteripäivät,
  raporttikohtaiset 200 kirjausta / 500 tarviketta ja keskeneräisen
  version ehdot tarkistetaan moduulivalidaattorissa myös kannasta luettaessa.
  SQLite length ei ole Kotlinin/TypeScriptin UTF-16-pituusmittarin korvike.
  Tietokanta ei rekisteröi tätä varten omia SQL-funktioita tai parseria.

Tietokannan rajoitteet ovat lisäsuoja ohjelmointivirheitä vastaan.
Ne eivät anna suojaa samalla käyttöjärjestelmätilillä toimivan hyökkääjän
kaikkia tiedostomuutoksia vastaan eivätkä korvaa palautuksen schema-porttia.
[SQLite: avaimet, CHECK ja NOT NULL](https://www.sqlite.org/lang_createtable.html) ·
[SQLite: yhdistelmäviitteet](https://www.sqlite.org/foreignkeys.html) ·
[SQLiten length](https://www.sqlite.org/lang_corefunc.html#length) ·
[REPLACE ja triggerit](https://www.sqlite.org/lang_conflict.html)

## Atomiset kirjoitukset ja revisiot

Ensituonti tallentaa alkuperäisen, sen listaprojektion, tuoreen
`unhandled`-tilan revision ja tuontiauditin yhdessä transaktiossa.
Se ei luo työversiota tai lisätietoa. Sama alkuperäinen uusintahaussa
ei muuta mitään näistä eikä tuota uutta muutos-auditia.

Sisältö, lisätiedot ja käsittelytila noudattavat
[hyväksyttyä tallennusmallia](content-save.md#backendin-käsittely-ja-kuittaus):
oikeudet ja elinkaarivaraus, aiemman kuittauksen tarkistus ennen
expectedRevision-vertailua, atominen muutos + uusi revisio + audit + kuittaus.
No-op tallentaa vain kuittauksen. Näin alkuperäisen muokkaustilaan syntyvät
rivitunnisteet eivät yksin luo työversiota.

Työversion kirjausten `position` on yksikäsitteinen raportin sisällä,
tarvikkeen position kirjauksen sisällä. Molemmat ovat nollasta alkavia,
aukottomia esitysjärjestyksiä; UUID ei vaihdu järjestettäessä.
Rivien vaihto tehdään yhdessä transaktiossa: poista vain kyseisen
työversion tarvikerivit ja kirjaukset lapsista alkaen, kirjoita hyväksytyt
nykyiset rivit samoine tunnisteineen ja uusine järjestyksineen.
Työversion otsikkoa ei poisteta REPLACE-operaatiolla.
Rollback palauttaa vanhan kokonaisuuden. Raportin alkuperäinen,
lisätiedot ja käsittelytila eivät vaihdu rivien päivityksessä.

Jokaisella alkuperäisellä raportilla on täsmälleen yksi pysyvä
`reportImported`-tapahtuma samalla yritys- ja raporttitunnisteella.
Myös eri tapahtumatunnisteella yritetty ensituontirivin korvaus hylätään,
jotta alkuperäinen tapahtuma säilyy. Muut saman raportin muutokset
voivat tuottaa useita saman toiminnon tapahtumia.

Auditin hyväksytyt business-toiminnot ovat `reportImported`,
`workingCopyChanged`, `officeNotesChanged` ja `handlingStateChanged`.
Tuonnin mutation-/lähtörevisioviitteet saavat puuttua; paikallinen
muutos viittaa omaan mutationId:hen ja revisioihin.
Auditin tekijä on vahvistettu paikallinen actor, ei pilven lähettäjä-UID.
Audit ei sisällä raporttitekstiä tai vanhaa täyttä työversiota.
Ensiversiossa audit säilyy raportin mukana, ilman automaattista poistoa.
Audit on append-only; kuittaussiivous ei poista sitä.
Auditin ja kuittausten UPDATE sekä olemassa olevan avaimen korvaava
INSERT estetään. Kuittausten poistolle jää vain hallittu retention-polku;
auditin DELETE estetään tämän ensiversion skeemassa.
Activity-projektiota ei lisätä tässä palassa.

## Paikallisen kuittauksen vertailu ja kapasiteetti

Hyväksytty vertailusopimus on `comparison_version = 1` ja SHA-256
Node-alustan nykyisellä kryptografiarajapinnalla. Ei uutta riippuvuutta.
Syöte on UTF-8-domainvakio `eky.work-report-mutation.v1\0` ja sen
perässä kanoninen JSON-taulukko
`[companyId, reportId, actorId, section, expectedRevision, payload]`.
Payload sisältää vain kyseisen tallennusosan kaikki kirjoitettavat kentät;
rivitunnisteet ja taulukoiden järjestys ovat mukana.
MutationId ja vertailuversio tarkistetaan erikseen kuittauksen avaimesta
ja sarakkeesta. Hashia ei oteta asiakkaalta. request_sha256 on tasan 64 pientä
heksamerkkiä; domainvakion lopun `\0` tarkoittaa yhtä 0x00-tavua.

Kanonisointi käyttää suljetun skeeman ASCII-avainnimien
leksikografista järjestystä, säilyttää taulukoiden järjestyksen sekä
puuttuvan kentän eron tyhjästä ja sallitusta nullista. Tekstiä ei
normalisoida. Kokonaisluvut ja merkkijonojen escape-esitys käyttävät
hyväksyttyä kompaktia siirtosarjallistusta.
Tämä on moduulin rajattu vertailumuoto, ei yleinen JSON-kehys tai
raportin alkuperäisen vertailun korvaaja. Tiiviste on paikallinen
pyynnön vastaavuustieto, ei käyttäjän autentikointi.

Hyväksytty kapasiteettiraja on **100 000 kuittausta yritystyötilassa** ja
enintään **1 KiB:n looginen kuittaustietue** suljetuista kentistä
sarjallistettuna. Mittausesitys on kanoninen UTF-8-JSON-taulukko sarakkeista
`[company_id, report_id, mutation_id, section, actor_id, comparison_version,
request_sha256, expected_revision, outcome, result_revision, committed_at]`
täsmälleen tässä järjestyksessä, samalla teksti-/lukusarjallistuksella kuin
vertailusopimuksessa. Kirjoittaja ja palautus käyttävät samaa mittaa.
Varsinaisia tekstipyyntöjä ei tallenneta kuittausriviin.
Looginen katto ei ole koko SQLite-tiedoston tai indeksien levytilatakuu.
Toteutus mittaa levytilan ja kirjoitusajan tällä rajalla.
Voimassa olevia kuittauksia ei poisteta kapasiteetin saavuttamiseksi.
Uusi muutos peruuntuu atomisesti, jos uutta kuittausta ei voida säilyttää.
Raja koskee myös uuden mutationId:n no-op-operaatiota: onnistumista ei
vahvisteta ilman pysyvää kuittausta. Vanhan tuloksen luku ja saman
operaation aiempi kuittaus toimivat edelleen; ne tarkistetaan ennen
uuden kapasiteetin varaamista.

Säilytys on jo hyväksytty **7 vrk alkuperäisestä commitista**.
Hyväksytty siivouserä on enintään 500 vanhentunutta riviä yhdessä lyhyessä
transaktiossa, terveen avauksen jälkeen ja sovitussa päivittäisessä
ylläpidossa. 500 on eräkoko, ei koko siivouskerran tai päivän poistokatto.
Toista eriä omistetun ylläpidon työbudjetissa ja jatka tarvittaessa
seuraavassa sallitussa ylläpitojaksossa. Ensin luetaan tavallisia
kuittauksia omasta indeksistään. Aikasuojatut käyttävät saman erän
jäljellä olevat lukupaikat omasta indeksistään. Siksi aikasuojatut
eivät vie tavallisten lukupaikkoja myöskään kylmäkäynnistyksessä.
Jos neljän erän työbudjetti
loppuu ennen jonon päätä, seuraava jakso jatkaa samassa runtimessa
viimeisestä avaimesta. Työtilan kirjoitusikkunan muutos mitätöi
jatkokohdan. Jokainen erä tarkistaa ajan ja suojat uudelleen. Aktiivisen
ratkaisun tarvitsemia kuittauksia ei poisteta.
Tuntematon tuleva leima lykkää koko erää; tunnetun suojatun tulevan
leiman vaikutus rajataan sen omaan kuittiin.
Restore säilyttää ajat eikä aloita seitsemää päivää uudelleen.
Havaitun kellopoikkeaman aikana tallennus säilyttää alkuperäisen UTC-ajan ja
kirjaa samassa transaktiossa kuitin muuttumattoman poistokynnyksen.
Migraation 041 paikallinen laskuri kerryttää vain käynnissä havaitun
monotonisen ajan alarajaa. Uudelleenkäynnistysten välistä aikaa ei arvioida
seinäkellosta. Suojattu kuitti voidaan poistaa vasta, kun sekä alkuperäisen
UTC-ajan seitsemän vuorokauden ehto että kuitin commitin jälkeinen
seitsemän vuorokauden havaittu alaraja täyttyvät. Backup ja restore
säilyttävät suojan ja sen mittarin samasta SQLite-kuvasta; ne eivät
palauta vanhaa kirjoituslupaa. Hallittu backendin sulku tallentaa
käynnissä havaitun ajan varmennetun työtilan kirjoitusvarauksella.
Laskurin yläraja jättää tilaa kokonaiselle uudelle suojalle; ylärajan
saavuttaminen pysäyttää vanhenemistodisteen kertymisen, ei tallennuksia.
Tavallisten kuittien ehdot eivät muutu.
Kuittauksen historialliselle revisiolle ei vaadita nykyistä vastinriviä.
Siivous ei kuulu readonly-inspectoriin tai palautuksen esivalidointiin.

### WR-02:n kuittaussiivouksen ajaminen

Work Reports omistaa poistoehdot. Backend-palvelin omistaa ajastimen ja sen sulkemisen.
Siivous saa alkaa terveen, pilotin vastaanottajaksi vahvistetun työtilan avauduttua.
Pitkän käyttöjakson aikana sama palvelin aloittaa enintään yhden siivousjakson 24 tunnissa.
Ajoväli mitataan kuluneena aikana. Kuitin ikä lasketaan alkuperäisestä UTC-commitista.
Unesta paluu ei käynnistä väliin jääneitä ajoja peräkkäin.

Yhdessä jaksossa on rajattu työbudjetti. Jokainen enintään 500 poiston transaktio
käyttää nykyisen profiilin kirjoitusvarausta. Vapauta varaus erien välissä ja anna
palautuksen tai sulun päästä vuoroon. Tarkista ennen seuraavaa erää sama käynnistyskerta,
yritys, avoin tietokanta ja terveystila. Sulun alkaessa peru ajastin, estä uudet erät
ja odota aloitetun erän päättymistä ennen kannan vaihtoa. Myös epäonnistunut käynnistys
vapauttaa sille jo luodun ajastimen.

Säilytä aktiivisen tulosselvityksen tarvitsema kuitti. Jos saman istunnon vanha
tallennuspyyntö voi vielä saapua, säilytä kuitti tai varmista yhteisessä kirjoituksen
aloitustarkistuksessa, että samalla avaimella ei enää aloiteta kirjoitusta.
Tarkistuksen ja poiston väliin ei saa jäädä uutta kirjoitusmahdollisuutta.
Tämä koskee myös pyyntöä, jonka body on vielä lukematta, ja muuttumatonta tallennusta,
jonka lähtörevisio on yhä `null`. Kuitin puuttuminen palauttaa tuloskyselyssä
`unknown`, kun käsittelyä tai vahvistettua tulosta ei ole tiedossa.

Jos rajattu muistikirjanpito ei pysty takaamaan suojaa, keskeytä poistot kyseisen
käynnistyskerran loppuajaksi. Säilytä olemassa olevat suojat ja käyttäjän erillinen
1 000 operaation sulkukiintiö. Kirjaa lykkäyksestä tekninen syy ilman liiketoimintatunnisteita.
Seuraava terve käynnistys voi jatkaa, kun edellisen käynnistyksen näkymäkahva ja
paikallisistunto ovat menettäneet kirjoitusvaltuutensa. Myöhäisten pyyntöjen
istuntokohtainen seuranta ei tarvitse omaa SQLite-taulua. Siivous tarkistaa myös
levylle tallennetun kellopoikkeaman suojan ennen kuitin poistamista.

Kohdekokeessa pidä muuttumattoman tallennuksen uusinta matkalla siivousrajan yli.
Varmista, että se ei luo uutta kuittia poiston jälkeen. Kata myös muistisuojan
täyttyminen, kellopoikkeama sekä palautus tai yrityksen vaihto erien välissä.
Tarkista, että vain poistokelpoiset kuitit muuttuivat.

## Listan haku ja indeksit

Hyväksytty ensimmäinen listalukija lukee yhdestä johdonmukaisesta
SQLite-lukukuvasta vain aktiivisen yrityksen ja pyydetyn ryhmän
otsikko-/kohdeprojektiot, ID:t, sisältölähteen ja vastaanottoajan.
Ei alkuperäis-JSONia, kirjauksia, tarvikkeita tai vapaita viestejä.
Työversion olemassaolo valitsee kaikki näkyvät sisältökentät;
kenttäkohtainen COALESCE alkuperäiseen ei toteuta tätä sääntöä.

Backend tekee [hyväksytyn hakusopimuksen](local-list-query.md) mukaisen
NFC-/fi-normalisoinnin, sanahaun ja `Intl.Collator('fi', { numeric: true, sensitivity: 'base' })`
-lajittelun koko rajatulle metadatajoukolle **ennen sivutusta**.
Sama joukko tuottaa osumamäärän ja sivun.
Ajurin versio, fi-lokaalin saatavuus ja sovitut Unicode-/numeroesimerkit
todennetaan paketoidussa Node-runtimessa. Ei uutta ICU-riippuvuutta,
FTS-taulua tai rendererissä tapahtuvaa lajittelua.
[Node-runtimen kansainvälistämistuki](https://nodejs.org/api/intl.html)

Hyväksytty lukubudjetti on **10 000 metadata-riviä ja 32 MiB luettua
UTF-8-metadataa per ryhmäkohtainen listaoperaatio**.
Rivit ja tekstisolut rajataan ennen materialisointia; ylimenevä sentinel
tunnistaa rajan ylityksen. Ylitys on näkyvä lukuvirhe, ei osittainen
onnistuminen, väärä osumamäärä tai hiljainen tulosten katkaisu.
Budjetti ei poista raportteja eikä ole pilvihaun 1 000 raportin katto.
Tämän vaihtoehdon riittävyys arvioidaan ennen ensimmäistä toteutusta.

Pääavainten/unique-rajojen lisäksi on hyväksytty:

- raporttien vastaanottojärjestys: `(company_id, cloud_received_at, report_id)`
- käsittelyryhmän rajaus: `(company_id, handling_state, report_id)`
- kirjausten järjestys: unique `(company_id, report_id, position)`
- tarvikerivien järjestys: unique `(company_id, report_id, entry_id, position)`
- kuittausten siivous: `(company_id, committed_at, report_id, mutation_id)`,
  041:ssä erilliset osittaiset indeksit tavallisille ja aikasuojatuille kuiteille
- ensituonnin osittainen UNIQUE-indeksi avaimella `(company_id, report_id)`
  riveille, joilla `action = 'reportImported'`
- auditin raporttikohtainen luku: `(company_id, report_id, occurred_at, event_id)`.

Indeksit tukevat rajausta, suhteita ja siivousta.
Ne eivät yksin toteuta FI-tekstijärjestystä tai substring-hakua.
Suurimman listabudjetin aika/muisti ja kuittausrajan levy/kirjoitusaika
kuuluvat tulevaan kapasiteettinäyttöön; niitä ei ole nyt mitattu.

## Sisältövalidaattori ja palautuksen kytkentä

Hyväksytty moduuliportti on `WorkReportSnapshotValidator` ja SQLite-toteutus
moduulin `infrastructure/`-kansiossa. Portti ei paljasta ajuria tai
tietokantayhteyttä; composition injektoi ne adapterille.
Yhteinen runtime koostaa yhden sisältötarkistusvaiheen, joka kutsuu
Work Reportsin validaattoria ja säilyttää Invoicingin oman
PDF-/katalogitarkistuksen erillisenä vastuuna.

Nykyinen `validateProfileArtifactCatalog` on Invoicing/PDF-kohtainen.
Work Reports ei toteuta InvoiceBackupArtifactCatalog-porttia eikä luo
tyhjää tiedostokatalogia saadakseen sisältötarkistuksensa ajetuksi.

Tuleva kytkentä kattaa nykyiset polut:

- [staged snapshot](../../../apps/backend/src/runtime/profileSnapshot/inspectStagedProfileSnapshot.ts)
- [candidate ennen/jälkeen migraation](../../../apps/backend/src/runtime/workspaceCandidate/runWorkspaceCandidateOperation.ts)
- [cold-/rollback-tarkistus](../../../apps/backend/src/runtime/profileSnapshot/runColdProfileInspection.ts)
- [aktiivisen profiilin tarkistus](../../../apps/backend/src/runtime/profileSnapshot/validateActiveProfile.ts).

Ensin todennetaan omistetun kannan koko schema/history nykyisellä
[database-portilla](../local-database-implementation-plan.md#varmuuskopion-schema-tarkistin);
vasta sitten integrity, FK, yritysidentiteetti ja moduulin sisältö.
Moduulin tarkistus käyttää samaa todennettua yhteyttä ja johdonmukaista
lukukuvaa kuin omistava tarkistusketju. SQL-tekstit ja JSON-solut rajataan
ennen materialisointia. Tuodun kannan SQL ei muodosta referenssiä.
Moduuli ei muuta schema-porttia,
restore-politiikkaa tai eristetyn tarkistuksen aika-/muistibudjettia.

Validaattori käy raportit ja lapsitiedot rajattuina lukuina:
yksi alkuperäinen, yksi työversio enintään 200/500 riveineen sekä
rajatut kuittaus-/audit-erät kerrallaan. Ei koko kannan JSONien
tai auditin materialisointia. Se tarkistaa ainakin:

1. Kaikkien rivien yritys- ja raporttisidoksen, työversion olemassaolon
   lapsille ja tasan yhden käsittelytilan jokaiselle raportille.
2. Tuetun alkuperäisversion, koon, lähetyksen vähimmäisehdot, lähde-/UID-/
   aikametadatan, reportId:n ja johdettujen listakenttien tarkan vastaavuuden.
3. Työversion ehdot: nimi ja kohde, annetut kelvolliset arvot,
   valinnaisen päivän uusi esitys, rivien ID:t, järjestys ja rajat.
   Alkuperäisen lähetysehtoja ei pakoteta keskeneräiseen työversioon.
4. Lisätiedon olemassaolo/tyhjennys, omat revisiot ja käsittelytilan enum.
5. Kuittauksen formaatti ja vertailuversio, yritys-/raporttiviitteet,
   enintään 100 000 kuittausta ja 1 KiB:n tietueraja sovitulla mittausesityksellä,
   suljetut enumit, hashin muoto ja revisionväliset ehdot:
   unchanged säilyttää lähtörevision myös sallittuna nullina;
   changed vaatii uuden ei-null-revision. handlingState vaatii aina
   ei-null-lähtö- ja tulosrevision. Historiallinen tulos saa erota nykyisestä.
   Migraation 041 kuvassa tarkistetaan lisäksi aikalaskurin ainoa rivi
   ja kuittikohtaisen suojan kelvollisuus. Aiempi 040-kuva ei vaadi suojaa.
6. Auditin suljettu toiminto, tekijä, ajat ja viitteet. Jokaiselle
   alkuperäiselle tarkistetaan ensituontitapahtumien määrä. Jos tapahtuma
   puuttuu tai niitä on useita, palautus hylätään ennen aktivointia.
   Tarkistus vain lukee kantaa. Historiallinen revisiotunniste on
   kelvollinen myös silloin, kun sitä vastaavaa nykyistä työversiota ei ole.

Muuttuneen nykytyöversion tiivistettä ei verrata vanhaan kuittaukseen:
kuittaus ei sisällä vanhaa payloadia eikä todista sen nykyistä sisältöä.
Vanhentunut mutta muuten kelvollinen kuittaus saa tulla backupista;
siivous alkaa vasta terveen palautuksen jälkeen.

## Alkuperäisen eheys ja hylätty palautus

Uusintahaku validoi myös paikallisen alkuperäisen ja sen metadatan
ennen [rakenteellista alkuperäisvertailua](cloud-read-integrity.md#järjestys-ja-alkuperäisen-vertailu).
Sama reportId vaatii saman lähdeympäristön, pilviyrityksen, lähettäjän,
ensimmäisen pilviajan ja koko raporttisisällön.
Toimiston työversio, lisätiedot, käsittelytila ja paikallinen tuontiaika
eivät kuulu alkuperäisvertailuun.

Kelvoton paikallinen alkuperäinen on eheysvirhe, ehjien alkuperäisten
ero ristiriita. Hyväksytty turvallinen tekninen syy on
`WR_FETCH_LOCAL_ORIGINAL_INVALID` / vaihe `compareOriginal`;
julkinen tilakuori käyttää olemassa olevaa `WR_FETCH_INTERNAL_ERROR`:a.
Diagnostiikan/incident-projektion laajennus on hyväksytty tämän paketin mukana.
Toteutus yhteiseen katalogiin ja lukijoihin on vielä tekemättä.
Vioittunutta alkuperäistä tai työversiota ei korvata hiljaa pilvikopiolla,
alkuperäisellä versiolla tai tyhjällä moduulilla.

Jo avatun kannan erillinen alkuperäisen lukukäyttötapaus säilyttää
[hyväksytyn eristyksensä](local-read-contract.md#alkuperäisen-erillinen-katselu):
se ei edellytä työversion tai lisätietojen onnistunutta lukua.
Tämä ei lievennä koko palautettavan profiilin validointia.

Palautuksen sisältövirhe hylkää koko candidaten ennen aktivointia.
Ei työraporttikohtaista osapalautusta eikä yhdistelyä.
Nykyinen aktiivinen yritys säilyy; jo alkanut aktivointi noudattaa
yhteistä rollback-/recovery-required-menettelyä.
Tuettu turvallinen virhekoodi ja vaihe kirjataan nykyiseen
[laatusopimukseen](quality-and-testing.md), ei omaan loggeriin.
[Recovery-runbook](../local-restore-recovery-runbook.md) omistaa epäselvän
palautuksen toimintatavan. Paikallinen sisältövirhe ei yksin todista hyökkäystä. Muodoltaan kelvollisen
JSONin ja sitä vastaavan projektion yhteinen muutos ei ole todettavissa
pelkällä sisältövalidoinnilla; tämä ei ole kryptografinen alkuperätodiste.

## Migraatio, backup ja elinkaari

Uusi moduulimigraatio saa numeron vasta hyväksytystä integraatiopohjasta.
Se luo taulut, indeksit ja guardit sekä päivittyy yhteisen runnerin
manifestiin/schema-referenssiin. Aiemmat SQL-migraatiot säilytetään
alkuperäisinä.

Validaattorin skeemavalinta tulee vahvistetusta applied-prefixistä:
ennen 040:tä `absentBeforeWorkReports`, 040:stä `v1` ja 041:stä `v2`.
Se ei tule backupin omasta väitteestä,
migraatioiden lukumäärästä tai epäonnistuneesta SQL-kyselystä.
Hyväksytyssä vanhassa prefixissä moduulia ei vielä ole; nykyisestä
schemasta puuttuva taulu tai guard on koko schema-portin virhe.
Historiallinen lähde tarkistetaan ennen migraatiota ja nykyinen tila sen
jälkeen. Normaali business-runtime vaatii nolla pending-migraatiota.

SQLite-migraatioketju, raportin schemaVersion, paikallisen kuittauksen
comparison_version ja backup-containerin versio pysyvät erillisinä.
Työraporttien taulut eivät itsessään vaadi uutta container-formaattia.
Uudemman tuntemattoman scheman/siirtoversion sisältöä ei pudoteta hiljaa
tai yritetä muuntaa taaksepäin.

| Sisältö | Desktopin backup |
| --- | --- |
| Alkuperäinen ja lähdemetadata, nykyinen työversio riveineen, lisätiedot, käsittelytila | Mukaan koko työtilan SQLite-snapshotissa. |
| Paikalliset onnistumiskuittaukset ja sovittu business-audit | Mukaan alkuperäisine aikoineen; ei kuittauksista palautuvaa kirjoitusjonoa. |
| Tallentamaton UI-syöte, ajastimet, hakuoperaation muistitila, käynnistysluvat ja cursor | Ei palautettavaa business-dataa. |
| Pilvitokenit, local-session, konekohtaiset salaisuudet ja pilvisidonnan laiteasetukset | Ei business-backupiin; nykyiset device-local-tiedot eivät korvaudu backupista. |
| Raportin PDF-esikatselu ja käyttäjän viemä PDF | Johdettuja kopioita, ei backuppiin tai palautuspisteeseen. Vain Avaa PDF muodostaa muistiesikatselun; siitä ei synny tiedostoa tai kopiota laskuarkistoon. |
| Myöhemmät kuvat | Oma myöhempi liite-/katalogi-/palautussopimus. |

Yhteinen backup ottaa koko SQLite-snapshotin maintenance-rajan sisällä;
ei elävän DB/WAL/SHM-tiedoston ad hoc -kopiota.
[Snapshotin omistaja](../local-backup-artifact-inventory.md#sqlite-database) ·
[SQLite backup API](https://www.sqlite.org/backup.html)

Pilvihaku, sisältökirjoitukset ja kuittaussiivous kuuluvat samaan runtimen
kirjoitusvaraukseen. Palautus/sulku estää uudet työt ja päättää tai odottaa
omistetut työt ennen kannan vaihtoa. Vanhat komennot, callbackit ja
autosave-ajastimet eivät siirry uuteen runtimeen edes samalla yritys-ID:llä.
Tarkka UI-/HTTP-kytkentä kuuluu kohtaan 5.

Palautus säilyttää yritysidentiteetin, reportId:t ja alkuperän.
Uusi workspaceId ei muuta yritystunnisteita.
Nykyiset exact-lineage-import/replace-rajat säilyvät
[ADR-0011:n](../../decisions/ADR-0011-local-multi-workspace-company-model.md) mukaan.
Pilvitokeni ei palaudu backupista; pilvioikeus ja yrityssidonta
vahvistetaan ennen hakua. Pilvihaku voi tuoda alkuperäisiä uudelleen,
mutta se ei palauta backupista puuttuvia toimiston muutoksia.

## Toteutuksen rinnalla kerättävä näyttö

- Uusi kanta ja nykyisen integraatiopohjan päivitys; historiallinen
  hyväksytty backup ilman moduulia → forward-migraatio → tyhjä moduuli.
  Väärä schema/history, puuttuva guard ja tuntematon versio pysähtyvät.
- Ensituonnin ja jokaisen tallennusosan atomisuus: muutos, audit ja kuittaus;
  no-op, levy-/audit-/kuittausvirhe ja rinnakkainen vanhentunut revisio.
- Kaikki kahdeksan taulua: puuttuva käsittelytila, orpo/vieraan yrityksen
  rivi, väärä avain, kelvoton alkuperäinen, alkuperäisestä poikkeava
  listaprojektio ja pilven alkuperäiseen nähden muuttunut sisältö, kelvoton työversio,
  puuttuva vs tyhjä, nullable päivä ja tyhjennetty lisätietotietue.
- Historiallinen kuittaus nykyisestä eroavalla revisiolla, vertailutiivisteen
  tunnetut tapaukset, kuittauskapasiteetti ja rajattu siivous.
- Listan 10 000 metadatarivin ja 32 MiB:n rajat, oikea fi-järjestys,
  Unicode/numeroesimerkit sekä osuma muulta kuin ensimmäiseltä sivulta.
- Normaali muutaman sadan raportin aineisto ja yksittäinen
  enimmäisraportti; eristetyn tarkistuksen nykyinen kokonaisbudjetti
  sisältää myös muiden moduulien nykyisen tarkistuksen.
- Hardened Windows packaged **backup → inspect → restore → restart → compare**:
  alkuperäinen, keskeneräinen työversio, lisätieto/tyhjennys, käsittelytila,
  audit ja historiallinen kuittaus säilyvät. Tuntemattomat/vioittuneet
  sisällöt hylätään turvallisesti.
- Ennen aktivointia hylätty candidate ja aktivoinnin keskeytys/rollback,
  vanhojen ajastimien esto, muiden yritysten eristys ja nykyisen laskutuksen
  palautuksen säilyminen toimivana.

WR-01:n [paketoidun palautuskokeen](../../../apps/e2e/tests/packaged/workReportRecovery.spec.ts)
sisältövertailu kattaa tässä vaiheessa 3/8 Työraportit-taulua:
`work_reports`, `work_report_local_state` ja `work_report_audit_events`.
Laajenna vertailu synteettisillä riveillä myös viiteen muuhun tauluun
viimeistään, kun niihin otetaan käyttöön kirjoituksia:
`work_report_working_copies`, `work_report_working_entries`,
`work_report_working_materials`, `work_report_office_notes` ja
`work_report_mutation_receipts`. Rajaus koskee kokeen rivivertailua,
ei koko SQLite-snapshotin sisältöä. Nykyrevision paketoitu ajo ja
sen tulos todennetaan erikseen.

Vertaa saman scheman sisältöä ennen normaalia ylläpitosiivousta.
Historiallisessa migraatiossa vertaa omistavia business-arvoja ja
odotettua schema-muutosta; koko tietokannan tavuhashin ei oleteta säilyvän
migraation yli. Salaisuuksia, sisältöä tai tiivisteitä ei tulosteta
julkisiin testeihin tai diagnostiikkaan.

Tämä on hyväksytty suunnittelusopimus. DDL ja tarkka sovitinkytkentä
katselmoidaan ennen toteutuspalaa; kapasiteettinäyttö kerätään toteutuksessa.
[Kohta 5](desktop-views-and-lifecycle.md) tarkentaa näkymät ja elinkaarikytkennät. Tässä kierroksessa ei
ole ajettu migraatio-, SQLite-, backup- tai palautustestejä.
