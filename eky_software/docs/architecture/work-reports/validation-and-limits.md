# Työraporttien validointi ja kokorajat

**Kenttä-, tunti-, määrä-, rivi- ja raporttikokorajat hyväksytty 16.11.2026.**
Hyväksyntä kattaa alla olevat lukuarvot, annetun nollan hylkäämisen,
24 tunnin kirjauksittaisen rajan sekä raportin 256 KiB:n ja pilvihaun
vastauksen 1 MiB:n rajat. [Paikallinen v1-koe](../../../apps/work-report-relay/README.md) kattaa lähetyksen kentät ja 256 KiB:n rajan sekä hyväksytyn raportin haun. Aiemmin hyväksytyt vähimmäistiedot,
sadasosat ja laskutuksen yksikkömalli säilyvät. Tavoite on vapaamuotoinen mutta rajattu raportti,
jota voi täydentää useana päivänä.

## Lähtökohta nykyisestä laskutuksesta

Lähdekoodista tarkistettu 16.11.2026:

| Asia | Nykyinen laskutus ja merkitys raportille |
| --- | --- |
| Listan rivimäärä | 5 / 20 / 50 / 100, oletus 20. Työraportit käyttää samaa paikallista käytäntöä; pilvihaun 20 raportin erä on erillinen. |
| Määrän esitys | Kokonaislukuiset sadasosat; lomakkeessa pilkku tai piste ja enintään kaksi desimaalia. Tämä esitystapa on jo hyväksytty työraporteille. |
| Nollamäärä | Laskulomake hylkää nollan, mutta laskuluonnoksen backendin perustarkistus sallii ei-negatiivisen turvallisen kokonaisluvun. Tästä erosta ei päätellä raportille valmista nollasääntöä. |
| Yksikkö | Vakiot h / kpl / pv / km / erä / pak; oma yksikkö 1–8 UTF-16-koodiyksikköä ja Unicode-kirjaimet/numerot, piste tai yhdysmerkki. |
| Teksti- ja kokoesimerkit | Valinnaiset lyhyet tekstit enintään 500, rivikuvaus/huomautus 5 000 UTF-16-koodiyksikköä; luonnoksessa 1–500 riviä ja kirjoituspyynnössä enintään 256 KiB. Nämä eivät automaattisesti ole työraportin rajat. |

Lähteet:
[listavalitsin](../../../apps/web/src/features/invoicing/components/ApprovedInvoiceListSection.tsx),
[lajittelu ja oletus](../../../apps/web/src/features/invoicing/approved/approvedInvoiceListFilters.ts),
[lomakkeen määrät](../../../apps/web/src/features/invoicing/form/invoiceDraftFormValidation.ts),
[backendin määrälaskenta](../../../apps/backend/src/modules/invoicing/domain/invoiceLineBaseCalculation.ts),
[yksikkövalinnat](../../../apps/web/src/features/invoicing/form/invoiceRowOptions.ts),
[domainin yksikkösäännöt](../../../apps/backend/src/modules/invoicing/domain/invoiceDraftRules.ts),
[HTTP-kenttärajat](../../../apps/backend/src/modules/invoicing/http/invoiceDraftRequest.ts)
ja [pyyntökoko](../../../apps/backend/src/modules/invoicing/http/invoiceDraftRoutes.ts).

Tämä suunnitelma ei muuta laskutuksen nykyisiä sääntöjä tai korjaa sen
lomake-/backend-eroja sivutyönä. Työraportin lähtöaineiston muuntaminen
laskuksi saa myöhemmin Invoicingin omat tarkistukset ja snapshotin.

## Hyväksytyt kenttärajat

| Kenttä | Hyväksytty enimmäispituus | Vähimmäisehto |
| --- | --- | --- |
| Raportin nimi | 200 | Vähintään yksi muu kuin tyhjämerkki. |
| Kohteen nimi | 500 | Kohteen nimi tai osoite vaaditaan. |
| Kohteen osoite | 500 | Kohteen nimi tai osoite vaaditaan. |
| Taloyhtiö / isännöintitoimisto | 500 | Valinnainen. |
| Kirjauksen työn kuvaus | 5 000 | Valinnainen, jos kirjauksessa on muuta kelvollista sisältöä. |
| Tarvikkeen nimike | 5 000 | Ei-tyhjä nimike jokaiselle annetulle tarvikeriville. |
| Työntekijän Viesti toimistolle | 10 000 | Valinnainen, jos raportissa on vähintään yksi kelvollinen kirjaus. |
| Toimiston lisätiedot | 10 000 | Valinnainen erillinen paikallinen kenttä. |

Luvut tarkoittavat tässä **UTF-16-koodiyksiköitä**, jotta Kotlinin ja
TypeScriptin toteutukset voidaan sovittaa laskutuksen nykyiseen
pituusmalliin. Tämä ei ole käyttäjän näkemien merkkien täydellinen laskuri:
esimerkiksi osa emoji-merkeistä vie kaksi yksikköä.
Näkyvät laskurit ja virheet suunnitellaan saman rajan mukaan.

Tekstin on oltava kelvollista Unicodea. Ympäröivän tyhjän tekstin
tunnistus määritellään samoilla synteettisillä tapauksilla kaikille
kolmelle toteutukselle; eri runtimejen oletus-trimmiä ei oleteta
automaattisesti samaksi. Monirivisen viestin sisäinen sisältö ja
rivinvaihdot säilyvät. Tekstiä ei katkaista tai normalisoida huomaamatta
enimmäisrajaan sopivaksi.

Paikallisen v1-toteutuksen sisältötestissä Unicode `White_Space` ja U+FEFF
ovat tyhjää tekstiä. Hyväksytyn tekstin alkuperäiset merkit säilyvät.
Androidin vastaavuuden voi tarkistaa samoilla tapauksilla.

Vakio- ja oma yksikkö käyttävät hyväksyttyä laskutuksen mallia.
Mobiili muotoilee oman yksikön ennen lähetyksen lukitusta.
Siirtosopimus edellyttää jo hyväksyttävää, ympäröivistä tyhjämerkeistä
puhdistettua 1–8 yksikön tekstiä; palvelin ei hyväksy ylipitkää arvoa
vain siksi, että se lyhenisi trimmaamalla.
Yksikön mahdollinen tuleva yhteinen toteutus rajataan erikseen ilman
riippuvuutta laskutusmoduulin sisäiseen adapteriin.

### Hyväksytty tekijänimi

[Nimi- ja profiilimalli](android.md#oma-nimi-profiili-ja-raportin-tekijänimi)
on hyväksytty 17.11.2026. Valinnainen authorName on 1–200 UTF-16-yksikköä
kelvollista yksirivistä Unicodea ja sisältää muun kuin tyhjämerkin.
Tyhjä lomakekenttä jätetään JSONista pois, explicit null hylätään.
Nimi kuuluu alkuperäisen 256 KiB:n kokonaisrajaan. Se ei ole tunnistus-
tai roolitieto, eikä alkuperäistä nimeä muokata desktopin työversiossa.

## Hyväksytyt tunti-, määrä- ja rivirajat

| Asia | Hyväksytty raja |
| --- | --- |
| Kirjauksia raportilla | Enintään 200. Samalle päivälle voi edelleen kirjata useita työvaiheita. |
| Tarvikerivejä raportilla | Enintään 500 yhteensä kaikkien kirjausten yli. |
| Annettu työaika yhdellä kirjauksella | 0,01–24,00 tuntia eli kokonaislukuna 1–2 400 tunnin sadasosaa. |
| Annettu tarvikemäärä | 0,01–999 999,99 yksikköä eli kokonaislukuna 1–99 999 999 sadasosaa. |
| Nolla, negatiivinen tai yli kahden desimaalin syöte | Hylätään annetusta arvosta. Puuttuva työaika säilyy puuttuvana. |

Tuntien yläraja koskee tässä vain yhtä kirjausta.
Mahdollinen saman päivän kokonaistuntien tarkistus on erillinen
tuotepäätös: sitä ei lisätä tämän hyväksynnän sivuvaikutuksena.
Eri raporttien välistä työaikavalvontaa ei suunnitella ensiversioon.

Puuttuva tunti ei ole nolla. Jos työaikaa ei haluta ilmoittaa, kenttä
jätetään tyhjäksi. Kuvaus tai kelvollinen tarvikerivi voi silti täyttää
kirjauksen sisältöehdon. Pelkkä toimistoviesti sallii edelleen
`entries: []` -raportin. Päiväyksen automaattinen ehdotus ei yksin
tee kirjauksesta lähetyskelpoista.

Syötteet `7`, `7.5`, `7,5` ja `7,25` muunnetaan täsmällisesti
arvoiksi `700`, `750`, `750` ja `725`.
Desimaalia ei lasketa epätarkalla liukulukukertolaskulla ja hiljaisella
pyöristyksellä. Yli kaksi desimaalia ei pyöristy hyväksytyksi arvoksi.
JSONissa annettu arvo tarkistetaan sallituksi turvalliseksi kokonaisluvuksi;
merkkijono, murtoluku tai ylisuuri luku ei muutu luvuksi hiljaisesti.
Yhteenvetojen summauksessa tarkistetaan myös kokonaisluvun turvallinen alue.

Työpäivä on kelvollinen kalenteripäivä `YYYY-MM-DD`-muodossa,
ei aikavyöhykkeellinen vastaanottoaika. Mahdolliset menneen tai tulevan
työpäivän käyttörajat päätetään erikseen; tässä ei pakoteta raporttia
yhden päivän tai viikon sisään.

## Raportin ja siirron yhteinen kokoraja

Hyväksytyt raportti- ja siirtokokorajat:

| Kokonaisuus | Hyväksytty raja |
| --- | --- |
| Androidin lähettämä yhden raportin JSON-body | 256 KiB eli 262 144 UTF-8-tavua. Rajataan ennen koko bodyn jäsentämistä palvelimessa. |
| Säilytettävä alkuperäisen sisältö-JSON | Enintään 256 KiB sovitulla version mukaisella sarjallistuksella; lähdemetadata säilyy erillään. |
| Pilven yhden hakuvastauksen body | 1 MiB eli 1 048 576 UTF-8-tavua yhteensä: raportit, lähdetiedot, vastaanottotiedot, JSON-rakenne ja kursori mukaan lukien. |
| Pilven raporttimäärä yhdellä sivulla | Hyväksytty enintään 20; tavuraja voi pienentää määrää. |

Kenttärajat, rivimäärärajat ja kokonaiskoko ovat **yhtä aikaa voimassa**.
Ne eivät lupaa, että 200 enimmäispituista työkuvausta ja 500
enimmäispituista tarviketta mahtuisivat samaan raporttiin.
Mobiili tarkistaa todellisen lähetettävän UTF-8-JSONin koon ennen
lukitusta ja näyttää kokonaisrajan ylityksen ymmärrettävästi.
Pilvi ja desktop tarkistavat oman luottamusrajansa uudelleen.

Sama looginen sisältö voi saada eri tavumäärän JSONin escape- ja
muotoilusäännöillä. Sarjallistuksen, raw-pyynnön ja säilytettävän
sisällön tarkka mittaustapa sovitaan siirtoversion osana ja
todennetaan Kotlin/TypeScript-sopimustapauksilla.
Pelkkää merkkimäärää tai mahdollista HTTP Content-Length -arvoa
ei käytetä vastaanotettavien tavujen ainoana suojana.

Enimmäiskokoisen kelvollisen raportin on mahduttava yksin hakuvastaukseen
myös rajattujen lähdetietojen ja jatkokursorin kanssa.
Sivutus palauttaa vain mahtuvan yhtenäisen alkuosan; cursor muodostetaan
viimeisestä palautetusta raportista.
Liian suurta yksittäistä raporttia ei ohiteta eikä sen rivejä katkaista.
[Hakuvastauksen koon käsittely](read-api.md#sivun-loppu-ja-kokorajat)

Toimiston työversion rakenne käyttää samoja sisältökenttien ja rivien
rajoja, mutta sillä on hyväksytyt kevyemmät vähimmäisehdot.
Sen paikallisen pyyntökuoren, rivitunnisteiden, revisioiden ja
tallennusoperaatiotietojen tavubudjetti määritellään paikallisen API:n
yhteydessä; 256 KiB:n pilviraporttirajaa ei kopioida siihen tarkistamatta
lisämetadataa. [Paikalliset pyyntökokorajat](receipt-retention-and-limits.md#paikallisten-pyyntöjen-kokorajat)
on hyväksytty erikseen: koko työversion pyynnölle 384 KiB, lisätiedoille
64 KiB ja pienille komennoille 1 KiB. [Vastauskoot ja tallennusvirheet](local-responses-and-save-errors.md)
on myös hyväksytty. Myös [sisältötallennuksen vastausrakenteet ja virhekoodit](local-response-contract.md)
sekä lisätietojen ja käsittelymerkinnän tarkennus on hyväksytty. Toimiston lisätiedot kulkevat omassa tallennuksessaan.

Kuvia ei myöhemmin upoteta tähän JSONiin base64-muodossa.
Raporttiin liittyvät kuvat saavat erillisen tallennus- ja liitesopimuksen
pysyvän raporttitunnisteen avulla.
Näin tekstiraportin nykyinen kokoraja ei ole tulevan kuvan kokoraja.

## Käyttäjäpalaute ja testit

Rajasta kerrotaan ensisijaisesti kyseisen kentän tai raportin yhteydessä.
Keskeneräistä kirjoitusta ei poisteta rajan ylittyessä.
Lähetys estetään ennen lukitusta; virheellistä toimistomuokkausta ei
automaattitallenneta eikä muuteta hiljaa nollaksi tai lyhyemmäksi tekstiksi.

Raja-arvot testataan yhtä pienemmällä, täsmälleen rajalla ja yhtä
suuremmalla arvolla. Mukaan kuuluvat:

- pilkku/piste, sadasosan täsmällinen muunnos, nolla, negatiivinen, murtoluku ja ylivuoto
- puuttuva tunti, pelkkä viesti, tyhjämerkkejä sisältävä pakollinen kenttä ja pelkkä päiväysehdotus
- ääkköset, emoji, yhdistelmämerkit, rivinvaihdot ja oman yksikön Unicode
- monipäiväinen raportti, useita kirjauksia samalla päivällä ja kaikkien kirjausten tarvikerivien yhteismäärä
- UTF-8- ja JSON-escape-koko sekä kenttä-/rivikattojen yhteinen tavuraja
- enimmäiskokoisen raportin hakeminen metatietoineen ja tavurajaan katkaistu monisivuinen haku
- vanhan siirtoversion raportin luettavuus, jos myöhempi versio muuttaa rajoja
- sisältöä paljastamattomat kenttävirheet, tekniset lokit ja diagnostiikkaprojektiot.

Toteutusvaihe käyttää [rinnakkaista laatu- ja testaussuunnitelmaa](quality-and-testing.md).
Tässä ei ole tehty runtime-, emulaattori- tai sovellustestejä.

## Seuraavat päätökset

Kenttä- ja rivimäärärajat, nollan käsittely, kirjauksen 24 tunnin enimmäisarvo
sekä 256 KiB / 1 MiB -rajat on hyväksytty. Niiden myöhempi muuttaminen vaatii
uuden päätöksen ja vanhan aineiston yhteensopivuuden tarkistuksen; käyttäjän
sisältöä ei katkaista. Sarjallistuksen ja eri runtimejen vastaavuus sekä
raja-arvojen todentaminen ovat edelleen toteutusta edeltävää työtä.

Koko hakukierroksen [määrä-, pyyntö- ja aikarajat](read-api.md#hyväksytyt-haun-aika--ja-määrärajat)
on hyväksytty 17.11.2026. Cursorin pituus ja lähdemetadatan rajat
sekä v1-sarjallistus ja jäsentäminen on koottu
[seuraavaan tarkennusehdotukseen](cloud-read-integrity.md).
Istunnon elinkaari ja [paikallisen API:n](local-api.md) jäljellä olevat
tarkennukset ovat seuraavia teknisiä sopimuksia. Paikallisen API:n pyyntö- ja vastausbudjetit on hyväksytty
erikseen. Myös [sisältötallennuksen vastausrakenteet ja virhekoodit](local-response-contract.md)
sekä lisätietojen ja käsittelymerkinnän tarkennus on hyväksytty. Pilviraportin raja ei yksin kata paikallisia rivitunnisteita ja kuittaustietoja. Hyväksytyt luvut ovat EKYn omia rajoja, eivät palvelun
valmistajan ilmoittamia kiintiöitä tai väite nykyisen toteutuksen kapasiteetista.
