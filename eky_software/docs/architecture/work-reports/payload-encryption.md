# Työraportin sisältösalaus

**Ensiversion salausrajaus hyväksytty 17.11.2026.** Käytetään HTTPS:ää
ja Firestoren oletussalausta. Päästä päähän -salaus jätetään myöhemmäksi.
Nykyinen [JSON-siirtosopimus](cloud-relay.md#ensimmäinen-siirtosopimus)
ja Functionsin sisältövalidointi säilyvät. Alla oleva myöhemmän
sisältösalauksen arvio ei valitse algoritmia, kirjastoa, avainmallia
tai uutta siirtomuotoa eikä anna toteutuslupaa.
Desktopin oman laitetodisteen siirtäminen myöhemmäksi on
[erillinen hyväksytty päätös](app-check.md#desktopin-hyväksytty-ensiversio).

## Nykyinen suojaus ja lisäarvo

HTTPS/TLS suojaa Androidin ja Functionsin sekä Functionsin ja desktopin
välisen liikenteen. Firestore salaa tallennetun datan oletuksena
Googlen hallitsemalla salauksella. Nykyisessä suunnitelmassa Functions
käsittelee raportin selväkielisiä kenttiä validointia varten.
Tallennussalaus ei siten piilota sisältöä valtuutetulta palvelinluvulta.
[Firebasen siirto- ja tallennussalaus](https://firebase.google.com/support/privacy#data_encryption) ·
[Firestoren oletussalaus](https://firebase.google.com/docs/firestore/cmek)

Päästä päähän -salauksessa mobiili muodostaisi salatun raporttipaketin,
pilvi säilyttäisi ja välittäisi sen ja valtuutettu vastaanottaja avaisi
sisällön omalla purkuavaimellaan. Jos pilvellä ei ole purkuavainta
tai pääsyä sen käyttöön, raportin sisältö pysyisi salassa myös
pilvitietokannan luvun tai palveluidentiteetin lukuoikeuden väärinkäytössä.
Se ei estä pakettien poistamista, uusintaa tai kaikkia metatietovuotoja.

Salaus ei korvaa HTTPS:ää, Firebase Authia, jäsenyys- ja oikeustarkistuksia,
Androidin App Checkiä tai desktopin turvallista vastaanottoa.
Salausavain on eri asia kuin Firebase-istunto tai laitehyväksyntä.
Paikallinen SQLite-sisältö, PDF ja päätelaitteen suojaus jäävät omiksi
vastuiksi. Oikein salattu sisältö voi purkautua haitalliseksi tai
virheelliseksi raportiksi.

## Periaate mahdolliselle myöhemmälle toteutukselle

Arvioitava lähtökohta on vakiintunut julkisen avaimen salausratkaisu:
Android voi salata vastaanottajan julkisella avaimella, ja purku vaatii
vastaanottajan yksityisen avaimen. Käytetään ylläpidettyjä standardeja ja
hyväksyttyä toteutusta; omaa salausalgoritmia tai kaikkien asennusten
yhteistä koodiin upotettua avainta ei suunnitella.

Androidin on voitava varmistaa oikean vastaanottajan julkinen avain.
Pelkkä avaimen hakeminen samasta pilvestä ei suojaa avaimen
vaihtohyökkäykseltä, jos myös avainta jakava palvelu on vaarantunut.
Julkisen avaimen salaus ei itsessään todista lähettäjän henkilöllisyyttä.
Avaimeen luottaminen, sisällön eheys ja tekijän todentaminen ovat
erikseen ratkaistavia vaatimuksia.
[Googlen kuvaus julkisen avaimen salauksen ominaisuuksista](https://developers.google.com/tink/hybrid)

Lähde ei merkitse Tink-kirjaston tai tietyn algoritmin valintaa.
Kotlin/desktop-yhteensopivuus ja riippuvuudet arvioidaan ennen päätöstä.

## Vaikutukset nykyisiin sopimuksiin

| Sopimus | Mitä sisältösalaus muuttaisi |
| --- | --- |
| Pilven validointi | Functions voisi tarkistaa käyttäjän, oikeudet, kuoren, koon ja näkyvät metatiedot, mutta ei salattua nimeä, kohdetta, tunteja tai tarvikerivejä. Täysi sisältövalidointi tehtäisiin Androidissa ja desktopin backendissä purkamisen jälkeen. |
| Pilvikuittaus ja pysäyttävä virhe | Kuittaus todistaisi salatun paketin tallennuksen, ei sisällön kelvollisuutta. Purku- tai sisältövirhe voisi estää seuraavat raportit hyväksytyn pysäytyssäännön vuoksi; selvitysmenettely tarvittaisiin ennen pilottia. |
| Muuttumaton lähetys ja uusinta | Sama salattu paketti avainversioineen jäädytettäisiin jonoon. Jokaisen uusinnan uudelleensalaus voisi tuottaa eri tavut. Pakettien ja puretun alkuperäisen vertailu sekä avaimen vaihto kesken lähetyksen tarvitsevat uuden sopimuksen. |
| Työntekijän oma pilviluku | Pelkästään desktopille salattu paketti ei avaudu työntekijän uudella laitteella. Paikallinen lukukopio ei yksin toteuta sovittua oman raportin pilvilukua. Myös työntekijän purkuoikeus ja palautuminen ratkaistaan. |
| Avaimet ja palautuminen | Uusi Google-kirjautuminen ei palauta kadonnutta purkuavainta. Avainten varmistus, palautus ja uuden koneen käyttöönotto tarvitsevat oman hyväksytyn menettelynsä. |
| Useat vastaanottajat | Myöhempi toinen desktop tai uusi toimistokäyttäjä tarvitsee määritellyn pääsyn myös vanhoihin raportteihin. Käyttäjän lisääminen jäsenyyslistaan ei yksin riitä. |
| Näkyvät tiedot ja sivutus | Yritys, tekijä, raporttitunniste, vastaanottoaika ja paketin koko voisivat edelleen näkyä pilvelle. Näkyvien ja salattujen tietojen jako ja sidonta määritellään; nimiä tai osoitteita ei kopioida selväkieliseen hakuindeksiin huomaamatta. |
| Siirtoversio ja kokorajat | Salauskuori ja mahdollinen binäärin tekstikoodaus kasvattavat kokoa. Nykyisiä 256 KiB / 1 MiB -rajoja ei muuteta hiljaisesti. Tuntematon versio tai virheellinen paketti ei saa käynnistää salaamatonta fallbackia. |
| Tulevat kuvat | Liitteiden omat salausavaimet, vastaanottajat ja palautuminen liitetään pysyvään raporttitunnisteeseen erillisellä sopimuksella. Kuvia ei upoteta tekstiraporttiin. |

Tämä taulukko on nykyisestä arkkitehtuurista johdettu vaikutusarvio,
ei hyväksytty uusi API. Lähettäjän, yrityksen, raportin ja version
sidonta salattuun sisältöön on todistettava mahdollisessa toteutuksessa.
Avaimen vaihto ei peru jo vuotanutta sisältöä tai vanhaa purkuavainta.

Nykyinen [varmuuskopiointipäätös](../../decisions/ADR-0009-local-backup-encryption-and-recovery-points.md)
ja [Work Reportsin backup-raja](local-data-and-module.md) eivät
automaattisesti ratkaise uuden purkuavaimen palautusta. Konekohtaisen
safeStorage-salaisuuden ei oleteta siirtyvän business-backupissa.
Tässä ei laajenneta backupin sisältöä tai luoda uutta avaintallennusta.

## Hyväksytty ensiversion rajaus

Ensiversiossa käytetään HTTPS:ää, Firestoren oletussalausta sekä
nykyistä palvelimen oikeus- ja sisältövalidointia. Päästä päähän
-salaus siirtyy myöhemmäksi. Pilvi saa käsitellä raporttisisältöä
valtuutetussa käyttötapauksessa; sovellustason purkuavaimia tai
salattua raporttikuorta ei lisätä ensiversioon.

Myöhempi sisältösalaus edellyttää omaa salaus-, avainhallinta-,
palautumis- ja siirtosopimuspäätöstä. Jos vaatimukseksi myöhemmin
asetetaan sisällön piilottaminen myös pilvipalvelulta tai sen ylläpidolta,
nykyistä suojausmallia ei väitetä tämän vaatimuksen täyttäväksi.

Laajennettavuus säilytetään erottamalla siirtomuodon sovitin raportin
domain-mallista. Raporttitunniste pysyy samana, ja tuleva salauskuori
versionoidaan erikseen. Nykyiseen JSONiin ei lisätä käyttämättömiä
salauskenttiä tämän arvion vuoksi. Myöhemmän muutoksen työmäärää tai
vanhan aineiston suojaamista ei luvata automaattiseksi.

[Turvallinen vastaanottoketju](reception.md#pilvihaun-turvallinen-vastaanottoketju)
validoi sisällön myös mahdollisen purkamisen jälkeen.
Ennen sisältösalauksen hyväksymistä todistetaan lisäksi väärä/muuttunut
avain ja paketti, sama lähetys katkon jälkeen, työntekijän oma luku,
avaimen vaihto sekä uuden koneen palautus vanhoine raportteineen.
Tässä ei ole tehty kryptografian toteutusta tai ajonaikaisia kokeita.
