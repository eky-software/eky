# Work Reports

**Omistajuus hyväksytty 16.11.2026; toteutus suunnitteilla.**
[ADR-0014](../decisions/ADR-0014-desktop-work-reports-module.md) perustelee,
miksi Työraportit on desktopissa oma moduulinsa. Tämä dokumentti määrittelee sen vastuun.
[Kokonaisuuden suunnitelma](../architecture/work-reports/README.md) erottaa
hyväksytyt käyttöpäätökset avoimista toteutussopimuksista.

## Tarkoitus

Work Reports välittää työntekijän valmiin raportin toimiston käyttöön ja
omistaa raportin paikallisen toimistokäsittelyn. Ensiversion ketju on
Android → pilvisäilytys → desktopin manuaalinen vastaanotto.
Raportti voi kattaa useita päiviä samassa kohteessa tai sisältää vain
viestin toimistolle, kun lähetyksen vähimmäistiedot täyttyvät.

## Omistama tieto ja säännöt

Moduuli omistaa:

- pysyvän raporttitunnisteen ja raportin dokumenttiin kuuluvat työ- ja tarvikerivit
- muuttumattoman työntekijän alkuperäisen sekä varmennetut lähde- ja vastaanottotiedot
- valinnaisen paikallisen sisältötyöversion riveineen
- erilliset Toimiston lisätiedot ja paikallisen Käsittelemätön / Käsitelty -tilan
- omien muutostensa validoinnin, tallennuksen, tarkistettavat muutosversiot ja sovitun auditin
- raportin listauksen, avauksen ja muokkauksen käyttötapaukset sekä omasta tiedosta johdetut yhteenvedot
- oman raportin PDF-sisällön; toimiston PDF:ään kuuluvat kaikki tekstit, myös Toimiston lisätiedot. [PDF:n käyttöpolku](../architecture/work-reports/pdf-and-print.md) ja [tekninen sopimus](../architecture/work-reports/pdf-preview-contract.md) on hyväksytty.

Alkuperäinen tallentuu SQLiteen versionoituna JSONina. Sisältötyöversio
tallentuu relaatiomuodossa vasta ensimmäisestä sisältökorjauksesta.
Pelkkä lisätiedon tallennus ei kopioi raportin sisältöä.
Lisätiedot ja käsittelytila ovat erillisiä tietokokonaisuuksia saman
raportin alla. Työntekijän viesti luetaan aina alkuperäisestä.
[Tietomalli](../architecture/work-reports/local-data-and-module.md) tarkentaa
rakenteen; taulujen nimet, DDL ja tarkat API:t eivät ole vielä lukittuja.

Lähetyksen ja tuonnin ehdot eroavat toimiston keskeneräisen työversion
tallennusehdoista. Omistavat säännöt ovat
[desktop-suunnitelmassa](../architecture/work-reports/module-and-desktop.md).
Vastaanotto pysähtyy ensiversiossa virheelliseen tai ristiriitaiseen
raporttiin ja säilyttää jo vahvistetut tuonnit.
Jokainen manuaalinen hakukierros alkaa alusta ilman pysyvää kursoria;
tämäkin toimintatapa on hyväksytty.
[Vastaanoton suunnitelma](../architecture/work-reports/reception.md) ja
[hakusopimuksen suunnitelma](../architecture/work-reports/read-api.md)
erottavat hyväksytyn vastaus-, sivutus- ja virhepalautemallin vielä
avoimista teknisistä ratkaisuista.

## Mitä moduuli ei omista

Work Reports ei omista:

- asiakkaiden tai oman yrityksen master-dataa eikä kohdemasteria
- työmääräyksiä tai työn suunnittelua
- itsenäisiä operatiivisia työaika- tai materiaalitapahtumia
- varastosaldoja, palkkalaskentaa tai yleistä ERP-synkronointia
- laskuja, laskutuksen hinnoittelu- ja verosääntöjä tai laskun snapshoteja
- yleistä identiteetti-, käyttöoikeus-, varmuuskopio- tai lokitusinfrastruktuuria.

Raportin päiväkohtainen työrivi on asiakirjan sisältöä.
Se ei tuonnissa automaattisesti synnytä Work Entriesin työaikatapahtumaa
tai Material Entriesin materiaalitapahtumaa. Sama koskee tarvikerivejä.
[Moduulirajat](../architecture/module-boundaries.md#work-reports) ovat
yhteinen omistajuuslähde.

## Suhde muihin moduuleihin

| Moduuli | Myöhempi yhteys ja omistajuusraja |
| --- | --- |
| Invoicing | Lukee sovitun lähtöaineiston julkisen sopimuksen kautta ja omistaa laskun muodostuksen, hinnat, verot ja laskutushetken snapshotin. Raportin tunniste säilyy lähdeviitteenä. |
| Customers ja Sites | Tarjoavat myöhemmin hallitun asiakas- tai kohdekohdistuksen. Raportin vapaa kohdeteksti ei luo master-tietuetta automaattisesti. |
| Work Orders | Omistaa mahdollisen raportin taustalla olevan työmääräyksen. Työraportti voi syntyä ilman työmääräystä. |
| Work Entries ja Material Entries | Omistavat myöhemmät itsenäiset tapahtumat. Raportista tapahtumiksi muuntaminen ja kaksoisluonnin esto sovitaan erikseen. |
| Reporting ja mahdollinen Customer Overview | Voivat myöhemmin lukea turvallisia projektioita; eivät kirjoita raportin sisäisiä tietoja. |
| Activity ja Diagnostics | Mahdolliset projektiot sovitaan erikseen yhteisten audit- ja lokitusrajojen mukaan. Moduuli ei lisää niitä automaattisesti. |

Ensiversio ei kirjoita muiden liiketoimintamoduulien tauluihin.
Myöhemmät integraatiot käyttävät kapeita application-sopimuksia;
toisen moduulin repositorya tai infrastructure-adapteria ei käytetä.
Laskutus toimii edelleen ilman työraporttia. Koska Work Reports ei
säilytä täydellistä työversiohistoriaa, laskun lähdesisältö pitää säilyttää
Invoicingin omassa snapshotissa eikä vain raportin revisioviitteenä.

## Kerrokset ja turvallisuus

Domain ei riipu Firebasesta, SQL:stä tai Electronista. Application omistaa
käyttötapaukset, infrastruktuuri SQLite- ja pilvilukuadapterit.
Käyttöliittymä käyttää paikallista API-clientia. Composition antaa
käyttötapaukselle vain sen tarvitsemat portit.

Backend vahvistaa toimijan, oikeuden ja aktiivisen yritystyötilan.
Pilvi-identiteetti ei yksin määrää paikallista yritystä: luotettu
työtila–pilviyritys-sidonta tarkistetaan myös uusinnassa.
Raportin tekijä ei ole toimiston muokkauksen tekijä.
Raporttisisältö käsitellään ulkoisena syötteenä eikä suorita HTML:ää,
komentoja tai myöhempien AI-agenttien ohjeita.

Desktop lukee pilvestä ensiversiossa; paikallinen tallennus tai käsittelytila
ei kuittaa eikä päivitä pilviraporttia. Tokenit ja salaisuudet pysyvät
rendereristä, raporttidatasta, teknisistä lokeista ja business-backupista erillään.
Tarkka kirjautumis-, istunto- ja App Check -toteutus tarvitsee oman
[pilvisuunnitelman](../architecture/work-reports/cloud-relay.md) mukaisen näytön.

## Varmuuskopio ja palautus

Raporttien alkuperäiset, sisältötyöversiot riveineen, lisätiedot,
käsittelytila ja sovittu audit kuuluvat yritystyötilan SQLite-varmuuskopioon.
Hyväksytty PDF-suunnitelma muodostaa kopion vain Avaa PDF -painalluksesta,
ilman uutta auktoritatiivista business-tiedostoa. Oma sisäinen Work Reports
-temp-kansio säilyttää PDF:n vain katselun ajaksi ja siivotaan käytön päätyttyä.
Se on erillinen laskujen sisäisestä varastosta ja ulkoisesta laskuarkistosta;
automaattista kopiota laskuarkiston kansioon ei tehdä.
Esikatselun resurssit ja käyttäjän erikseen viemä PDF eivät kuulu automaattisesti
yritystyötilan backuppiin tai palautuspisteeseen. Raportin SQLite-data säilyy mukana.
Kuvat ovat myöhempi laajennus, joka saa oman liite- ja palautussopimuksensa.

Moduulin pitää määritellä snapshot-kytkentä, restore-validator,
formaattiyhteensopivuus ja recovery-testit ennen pysyvän tallennuksen toteutusta.
Tarkistukset kattavat yritysrajan, suhteet, alkuperäisen ja listatietojen
vastaavuuden sekä työversion kelpoisuuden.
Palautus säilyttää yrityksen identiteetin ja raporttitunnisteet.
Pilven uusintahaku ei palauta kadonneita toimiston muokkauksia.

## Toteutuksen laatuportti

[Diagnostiikka-, lokitus- ja testaussuunnitelma](../architecture/work-reports/quality-and-testing.md)
soveltaa EKYn yhteisiä ohjeita jokaiseen toteutuspalaan.
Work Reports omistaa omat business-audit-tapahtumansa. Tekninen lokitus
käyttää yhteistä R0-perustaa; Diagnostics omistaa turvallisen lukuprojektion.
Uusien tapahtumien nimet, kentät ja projektiot täsmennetään ennen instrumentointia.
[Kenttä-, tunti-, määrä-, rivi- ja kokorajat](../architecture/work-reports/validation-and-limits.md)
on hyväksytty 16.11.2026. [Paikallisen API:n suunnitelma](../architecture/work-reports/local-api.md)
kirjaa hyväksytyn luku-, tallennus- ja hakuoperaatioiden jaon. Tarkat reitit
ja tekniset sopimukset ovat vielä ehdotuksia. [Sisältötallennuksen malli](../architecture/work-reports/content-save.md)
on hyväksytty: rivien identiteetti, version tarkistava kokonaisuuden tallennus,
atominen vähimmäiskuittaus ja kadonneen vastauksen selvitys.
[Kuittausten säilytys-, selvitysaika- ja paikalliset pyyntökokorajat](../architecture/work-reports/receipt-retention-and-limits.md)
on hyväksytty. Myös [paikalliset vastausrajat ja tallennusvirheiden käsittely](../architecture/work-reports/local-responses-and-save-errors.md)
on hyväksytty. Myös [sisältötallennuksen tarkat vastausrakenteet ja virhekoodit](../architecture/work-reports/local-response-contract.md)
sekä [lisätietojen ja käsittelymerkinnän laajennus](../architecture/work-reports/local-response-contract.md#lisätietojen-ja-käsittelymerkinnän-vastaukset)
on hyväksytty. Myös [listan ja raportin avaamisen vastausrakenteet](../architecture/work-reports/local-read-contract.md)
on hyväksytty. [Alkuperäisen erillinen katselu](../architecture/work-reports/local-read-contract.md#alkuperäisen-erillinen-katselu)
on myös hyväksytty. Myös [listan hakupyynnöt](../architecture/work-reports/local-list-query.md)
sekä [PDF:n käyttöpolku ja toteutuslinja](../architecture/work-reports/pdf-and-print.md)
on hyväksytty.

[Pilven pääsysopimus ja pienemmät käyttörajat](../architecture/work-reports/cloud-access-and-limits.md)
on hyväksytty kohdassa 2 17.11.2026. Androidin offline-jonon,
lukituksen, pilvikuittauksen, uusinnan ja yritysrajan
[sopimus on hyväksytty kohdassa 3](../architecture/work-reports/android-delivery.md).
Myös Androidin backup-/siirtorajaus on hyväksytty.
[Desktopin SQLite ja palautus](../architecture/work-reports/desktop-storage-and-recovery.md)
on hyväksytty kohdassa 4, myös keskeneräisen työversion puuttuva päivä.
[Desktopin näkymät ja elinkaari](../architecture/work-reports/desktop-views-and-lifecycle.md)
sekä [nimi-/profiilimalli](../architecture/work-reports/android.md#oma-nimi-profiili-ja-raportin-tekijänimi)
on hyväksytty. Myös [PDF:n tekninen sopimus](../architecture/work-reports/pdf-preview-contract.md)
on hyväksytty kohdassa 6 ja tarkennettu 27.11.2026: muodostus vain Avaa PDF
-painalluksesta, esikatselu vain muistissa ja erillinen vienti uutena tiedostona.
[Koko ketjun katselmus](../architecture/work-reports/README.md#koko-ketjun-katselmus) seuraa yhteistä esimerkkiraporttia PDF:ään asti.
Tämä ei muuta desktopin moduulivastuita
malliksi, jossa Firebase kutsuttaisiin suoraan UI:sta.

## Avoimet toteutuspäätökset

- Kansiorakenteen lopulliset polut ja aluekohtaiset AGENTS-ohjeet [0.3.2-lähtöpohjassa](../architecture/work-reports/README.md#ehdotettu-etenemisjärjestys).
- Hyväksytyn SQLite-/indeksi-/palautussuunnitelman DDL ja migraatio sekä luku-/tallennussopimusten sovitus nykyisiin adaptereihin; kohdan 5 reitti- ja elinkaariehdotukset.
- Vastaanoton kursorisuojaus, kapasiteetti- ja aikarajat, alkuperäisen vertailu, paikalliset operaatiotilavastaukset sekä pysäyttävän virheen selvitysmenettely. Sivutuksen perusmalli on hyväksytty.
- Hyväksytyn revision- ja operaatiokuittausmallin pysyvä toteutus, myöhäisen kirjoituksen sulkeminen sekä sulku-, työtilanvaihto- ja palautuskytkentä.
- Hyväksytyn PDF-sopimuksen muistiesikatselun ja erillisen vientiwriterin todennus sekä pysyvän Unicode-fonttivalinnan ja lisenssin katselmointi ilman fonttimuutosta. Käyttöönottopolitiikka käsitellään erikseen.
- Käyttöoikeuksien tarkat nimet, auditoitavat tapahtumat ja turvalliset projektiot.
- Varmuuskopioinnin ja palautuksen tekninen rekisteröinti sekä vaadittava paketoitu Windows-näyttö.

[Integraatiomatriisin](../architecture/module-integration-matrix.md) rivi on
`planned`. Vastuun hyväksyntä ei väitä moduulia, integraatioita tai
palautuspolkua toteutetuiksi eikä hyväksy uusia riippuvuuksia.
