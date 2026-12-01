# Työntekijän Android-sovellus

Offline-toteutuksen suunnitteluluonnos. [Kokonaisuuden eteneminen](README.md).
[Kohdassa 3 hyväksytty toimitussopimus](android-delivery.md) omistaa jonon
tilat, yrityssidonnan, kuittauksen, uusinnan ja paikallisen suojausvalinnan.

Ensimmäisen Android-version suositus on Kotlin, Jetpack Compose, Room ja
WorkManager nykyisen
[EKY-teknologialinjan](../tech-decisions.md#päätös-mobiili-myöhemmin-kotlinilla)
pohjalta. Compose hoitaa näkymät, Room luonnokset ja lähetysjonon sekä
WorkManager verkkoyhteyttä odottavan taustatyön. React Native on
vertailukohta, jos iOS:lle tulee oma toimitustarve. TypeScriptin
uudelleenkäyttö arvioidaan silloin yhdessä taustatyön ja paikallisen
tallennuksen alustasovittimien kanssa.

Android Studion Gradle-projektin sijainti `eky_software/apps/mobile/`
on hyväksytty [päätöksessä ADR-0012](../../decisions/ADR-0012-android-app-project-location.md). Aloita yhdellä
Androidin sovellusmoduulilla (`app/`) ja ryhmittele Kotlin-koodi vastuun mukaan.
Mobiili, pilvi ja desktop käyttävät samaa [versioitua JSON-sopimusta ja
sopimustesteissä käytettäviä esimerkkejä](android-delivery.md#yhteinen-v1-siirtosopimus).
Rajaa Firebase Auth SDK, Room, WorkManager ja HTTPS-asiakas niiden omiin
sovittimiin. SDK-tuki, työkalut ja nimettyjen riippuvuuksien hyväksyntä
kuuluvat toteutussopimukseen.

| Vastuu | Ehdotettu rakenne sovelluksen sisällä |
| --- | --- |
| Työraportin lomake, omat raportit ja siirtopalaute | `workreports/ui` |
| Raportin malli, lähetysehdot ja yhteenveto | `workreports/domain` |
| Luonnoksen tallennus, lähetys ja jonon purku | `workreports/application` |
| Room-tietokanta, lähetysjono ja HTTPS-rajapinta | `workreports/data/local` ja `workreports/data/remote` |
| Jonon ajastus | `workreports/background`, WorkManager-sovitin |
| Tunnistus ja istunnon elinkaari | `auth`, Firebase Auth -sovitin |

## Kirjautuminen

Ensimmäisessä versiossa käytetään sovittua Google-kirjautumista
Firebase Authin kautta sekä
[työntekijän pilvioikeuksia](cloud-relay.md#sovittu-kirjautuminen-ja-pilvioikeudet).
[Rekisteröityminen on suljettu](cloud-relay.md#suljettu-rekisteröityminen);
sovellus tarjoaa kirjautumisen ylläpitäjän ennalta hyväksymälle tilille.
Firebase-istunto säilyy laitteella sovelluksen uudelleenkäynnistyksen
ja tavallisen verkkokatkon yli. Ensimmäinen kirjautuminen tehdään
verkossa. Auth-sovitin hoitaa Firebase-istunnon ja tokenin uusimisen.
Palvelin tarkistaa jäsenyyden ja oikeudet myös lähetysjonon
uusintayrityksissä. Tunnuksen vaihto ei siirrä vanhan käyttäjän jonoa
uudelle käyttäjälle. Paikallisten tietojen näkyvyys tunnuksen vaihtuessa
sekä uloskirjautuminen on hyväksytty [toimitussopimuksessa](android-delivery.md#omien-raporttien-luku-ja-paikallisen-datan-suojaus).
Pilven perumis- ja oikeustarkistukset on hyväksytty kohdassa 2.
[Google-kirjautuminen Androidissa](https://firebase.google.com/docs/auth/android/google-signin)

## Oma nimi, profiili ja raportin tekijänimi

**Nimi- ja profiilimalli hyväksytty 17.11.2026. Ei toteutusta.**
Hyväksyttyyn Google-kirjautumiseen liittyy ensimmäinen nimikysely
ja Profiili-näkymä, josta nimen voi myöhemmin vaihtaa.

Hyväksytty ensiversio:

1. Ensimmäinen kirjautuminen ja yrityssidonta vahvistetaan normaalisti.
   Sen jälkeen kysytään **Oma nimi**. Nimen voi jättää toistaiseksi
   antamatta, koska raportin tekijänimi säilyy vapaaehtoisena.
2. Sovellus säilyttää nimen omissa yksityisissä paikallisissa asetuksissaan
   vahvistetun ympäristö/projekti/UID/yritys-sidonnan alla.
   Profiili ei ole uusi pilven käyttäjärekisteri tai työntekijämaster.
3. Uusi raporttiluonnos kopioi oletuksen vapaaehtoiseen **Tekijän nimi**
   -kenttään raportin nimen yläpuolelle. Työntekijä voi muuttaa tai poistaa
   nimen luonnoksesta. Nimi ei vaadi toistuvaa kirjoittamista.
4. Profiili tarjoaa ensimmäisessä versiossa vain nimen muuttamisen.
   Teema ja muut asetukset ovat myöhempiä lisäyksiä saman näkymän omilla
   käyttötapauksilla; niille ei luoda tyhjiä toimintoja nyt.
5. Profiilin muutos vaikuttaa myöhemmin luotavien luonnosten oletukseen.
   Olemassa oleva luonnos säilyttää oman nimikenttänsä, ja lähetetyn
   raportin nimi säilyy jäädytetyn sisällön osana.
6. Tunnuksen/yrityksen vaihto ei tuo toisen sidonnan paikallista nimeä.
   Toisessa asennuksessa nimi asetetaan erikseen. Profiiliasetus noudattaa
   hyväksyttyä Androidin backup-/laitesiirtopoissulkua.

Hyväksytty raporttikenttä on valinnainen `authorName`.
Annettu arvo sisältää vähintään yhden muun kuin tyhjämerkin ja enintään
200 UTF-16-koodiyksikköä kelvollista yksirivistä Unicode-tekstiä.
Tyhjä nimikenttä jätetään JSONista pois ennen lähetyksen lukitusta;
siihen ei lähetetä nullia. Lopullinen siirtoteksti jäätyy raporttiin,
eikä palvelin hae tai päivitä nimeä Google-profiilista myöhemmin.

Nimi on itse ilmoitettu sisältötieto. Varmennettu `submittedByUid`
säilyy erillisessä palvelinmetadatassa; nimi ei määrää UID:tä, roolia,
yritystä tai hyväksyttyä käyttäjää. Nimeä ei kirjata teknisiin lokeihin.

Desktop näyttää nimen alkuperäisestä raportista raportin nimen yläpuolella.
Avauskuoressa on erillinen readonly-authorName (merkkijono tai null);
alkuperäisen katselu käyttää raportin omaa kenttää. Nimi ei tule toimiston
sisältötyöversion muokattavaksi eikä listan uudeksi sarakkeeksi.
Nimi säilyy SQLite-alkuperäisessä ja desktopin backupissa; uutta
taulua tai muokattavaa nimikopiota ei tarvita. Myös PDF näyttää saman
alkuperäisen nimen, kun se on annettu.

authorName kuuluu nyt suunnitellun ensimmäisen v1:n sallittuihin kenttiin.
Android/Functions/desktop-validaattorit, avauskuori, kokotestit,
alkuperäisvertailu ja palautus toteuttavat tämän saman valinnan yhdessä.
Kentän puuttuminen säilyy kelvollisena eikä jo jäädytettyyn jonoraporttiin
lisätä nimeä profiilimuutoksen vuoksi.
Tämä on ensimmäisen julkaistavan sopimuksen suunnittelupäivitys.
Ennen toteutusta varmista integraatiopohjasta, ettei vanhaa v1:tä ole jo
toimitettu; julkaistun sopimuksen laajennus tarvitsee oman versioinnin
ja vanhan version lukutuen. Suunnitteluhyväksyntä ei todista SDK-/pilvitoteutusta.

## APK-jakelu ja App Check

Omistaja valitsi ensimmäisen Android-version jakelutavaksi suoraan
asennettavan APK-tiedoston. Julkaisu allekirjoitetaan, ja allekirjoitus-
sekä päivitysmenettely sovitaan ennen jakelua. App Checkin Play
Integrity -asetukset sovitetaan Playn ulkopuoliseen jakeluun.
[App Check -suunnitelma](app-check.md#androidin-suora-apk-jakelu)
omistaa asetusten lähtökohdan ja oikealla laitteella tehtävän kokeen.
Debug-provider ei kuulu jaettavaan pilottiin.

## Tabletin näkymäehdotus

Seuraava asettelu on tarkoitettu arvioitavaksi virtuaalitabletilla.
Pohjana on [EKYn sinivalkoinen ilme](../../design/ui-principles.md#visuaalinen-peruslinja).
Käytä vaaleassa teemassa siniharmaita pintoja, valkoisia lomakealueita,
tummaa tekstiä ja sinistä ensisijaista toimintoa. Tee rivistä koko leveydeltään
painettava. Näytä raportin tila aina sanoin.

- **Omat raportit** avautuu käyttöönoton jälkeen. Päätoiminto on **Uusi raportti**.
  Näytä ensin jatkettavat luonnokset, sitten lähetykseen lukitut raportit tiloineen.
  Riviltä tunnistaa raportin nimen ja kohteen. Luonnoksesta pääsee jatkamaan
  kirjaamista, lukitusta raportista näkee sisällön ja toimitustilan.
  Profiilista voi vaihtaa uusien raporttien tekijänimen oletuksen.
- **Luonnos** on pystyasennossa yksipalstainen. Uudessa raportissa **Raportin ja kohteen tiedot**
  on auki. Otsikkorivin napautus sulkee tai avaa kortin missä tahansa kirjaamisen
  vaiheessa. Syötetyt tiedot säilyvät ja kirjauksia voi jatkaa kortin ollessa suljettuna.
  Suljettu kirjausrivi näyttää päivän, työn kuvauksen
  ja annetut tunnit. **Lisää kirjaus** avaa uuden rivin. Viesti toimistolle
  on käytettävissä myös raportissa, jossa ei ole työrivejä.
- **Yhteenveto ja lähetys.** Näytä riveistä lasketut tunnit ja tarvike-erittely
  sekä viesti ennen **Lähetä**-painiketta. Kerro painikkeen yhteydessä, että
  lähetys lukitsee raportin. Verkotta lukittu raportti näyttää esimerkiksi
  **Odottaa yhteyttä**. **Vastaanotettu pilveen** näytetään vasta, kun sovellus on
  tallentanut [pilven kuittauksen](android-delivery.md#pilvitallennus-ja-kuittaus).

### Käynnistys, navigointi ja ilme

Näkymäehdotuksessa käytetään Composen Material 3 -komponentteja ja EKYn
toimintovärejä. Kevyessä MVVM-mallissa näkymä välittää käyttäjän toimet
näkymäkohtaiselle ViewModelille ja näyttää sen tarjoaman tilan.
Luonnos palautetaan Roomista myös prosessin uudelleenkäynnistyksen jälkeen.
Lähetysehdot, lukitus ja jonon käsittely kuuluvat edellä kuvattuihin
sovellus- ja datakerroksiin. [Material 3 Composessa](https://developer.android.com/develop/ui/compose/designsystems/material3)
ja [Androidin arkkitehtuurisuositukset](https://developer.android.com/topic/architecture/recommendations).

- Kun sovellus käynnistetään, näytä järjestelmän lyhyen käynnistysruudun jälkeen
  koko ruudun täyttävä koivukuva myös palaavalle käyttäjälle. Kuvan näkyminen ja
  pehmeä häivytys kestävät yhteensä alustavasti 3–4 sekuntia. Siirry sitten
  kirjautumiseen tai säilyneellä, vahvistetulla istunnolla **Omiin raportteihin**.
  Vähennetyllä liikkeellä siirtymä tapahtuu suoraan. Taustalla jo avoimeen
  sovellukseen palattaessa jatketaan kesken olleesta näkymästä.
  Pilotin yritys määräytyy [vahvistetusta sidonnasta](android-delivery.md#tunnistus-ja-odotettu-yritys).
- **Myöhempi ulkoasutoive:** käytä samaa käynnistysruudun koivukuvaa myös
  Androidin kotinäytön sovelluskuvakkeen pohjana. Kokeile rajausta, jossa
  koivu ja EKY-teksti erottuvat pienessä koossa. Arvioi lopullinen rajaus
  tabletin kotinäytöllä käyttöliittymän viimeistelyn yhteydessä.
- Luonnos tallentuu automaattisesti laitteelle myös verkotta. Ilmaise
  tallennuksen onnistuminen vasta paikallisen kirjoituksen jälkeen.
  Jos tallennus epäonnistuu, säilytä syöte näkyvissä ja tarjoa uusintaa.
  Yläpalkin paluunuolella ja Androidin Takaisin-toiminnolla pääsee
  luonnoksesta omiin raportteihin ja yhteenvedosta takaisin luonnokseen.
  Varmista viimeinen paikallinen tallennus myös heti kirjoittamisen
  jälkeen poistuttaessa. **Tarkista raportti** avaa koko yhteenvedon.
  Muokkaus on mahdollista varsinaiseen **Lähetä**-toimintoon asti.
- Yläpalkin oikeassa reunassa on tekstinlukijalle nimetty **Profiili**.
  [Hyväksytyn profiilin](#oma-nimi-profiili-ja-raportin-tekijänimi) ensimmäinen
  asetus on oma nimi. Ulkoasuehdotus seuraa laitteen vaaleaa tai tummaa
  teemaa. Myöhemmin profiiliin voi lisätä teemavalinnan ja valinnan
  sovelluksen mukana tulevan kuvituksen ja yksivärisen taustan välillä.
- Koivukuvan jälkeen laatoittajakuva täyttää oletuksena koko näytön taustan
  kirjautumisesta alkaen. Sama kuva pysyy paikallaan myös raporttilistassa,
  lomakkeessa, yhteenvedossa ja profiilissa. Aseta tekstit ja kentät kuvan
  päälle vaalean tai tumman teeman luettaville pinnoille. Viimeistele kuvien
  rajaus ja käynnistyksen ajoitus tabletin pysty- ja vaaka-asennossa.

Arvioi asettelu samalla [kolmen päivän esimerkillä](../../../apps/work-report-relay/test/fixtures/bathroom.json)
ja [pelkällä viestillä](../../../apps/work-report-relay/test/fixtures/message.json).
Kokeile yhdellä kädellä uuden päivän lisäämistä, pilkullisen tuntimäärän
kirjoittamista ja luonnoksen löytämistä uudelleen. Tarkista pysty- ja vaaka-asento,
suurennettu teksti ja näytön näppäimistö. Nämä ovat ulkoasun arviointikohteita.

## Työraportin kirjaaminen

Raportin nimi näkyy työntekijän omien raporttien listalla. Kohteen nimi
ja työosoite kirjataan omiin kenttiinsä. Niiden alla voi täydentää
valinnaisen **Taloyhtiö / isännöintitoimisto** -kentän. Työntekijä voi
jatkaa samaa luonnosta verkotta useana päivänä. Luo pysyvä
raporttitunniste luonnosta luotaessa ja tallenna se luonnoksen mukana.
UUIDv4 on [kohdassa 3 hyväksytty tunniste](android-delivery.md#luonnos-ja-muuttumaton-lähetyspyyntö).

Näytä kirjaukset tiiviinä avattavina riveinä. Kirjauksella on työpäivä
sekä kentät työn kuvaukselle, työajalle ja tarvikkeille.
**Lisää kirjaus** avaa uuden rivin, jossa sovellus ehdottaa kuluvaa
päivää. Päivämäärää voi muuttaa, ja samalle päivälle voi lisätä useita
työvaiheita.

Käytä työpäiville muotoa `26/11/2026` (päivä/kuukausi/vuosi) kaikkialla,
missä ne näkyvät, myös listassa, lomakkeessa ja yhteenvedon aikavälissä.
Työntekijä voi syöttää päivän samassa muodossa. Raportin v1-siirrossa sama työpäivä on
`2026-11-26`. Tarkista näkymien viimeistelyssä, että aiemmin tallennettu
luonnos avautuu ja näyttää saman työpäivän.

Työntekijä syöttää työajan tunteina ja tarvikemäärät valitussa
yksikössä. Molemmissa kentissä voi käyttää pilkkua tai pistettä ja
enintään kahta desimaalia. Tarvikerivillä voi valita laskutuksen
vakioyksikön tai syöttää oman yksikön.

Raportilla on vapaaehtoinen monirivinen **Viesti toimistolle** -kenttä
koko raporttia koskeville havainnoille ja lisätiedoille. Kerro kentän
yhteydessä, että viesti näkyy toimistolle. Näytä ennen lähetystä
[yhteenveto kirjauksista](module-and-desktop.md#ensimmäisen-raportin-sisältö).

## Tallennus ja lähetys

Tämän perusmallin tarkka [jonon, pilvikuittauksen ja uusinnan sopimus](android-delivery.md)
hyväksyttiin kohdassa 3. Mukana on myös Androidin backup-/siirtorajaus.
Alla oleva kuvaus säilyttää hyväksytyt periaatteet.

Kun työntekijä painaa **Lähetä**, tarkista
[raportin vähimmäistiedot](module-and-desktop.md#lähetyksen-vähimmäistiedot)
ja näytä puuttuvat tiedot lomakkeella. Kelvollinen raportti lukitaan ja
lähetyspyyntö tallennetaan tarkalla raporttisisällöllä pysyvästi samassa
paikallisessa transaktiossa. Lukitus alkaa myös verkottomana. Näytä
oma raportti lukutilassa sekä siirron tila, kuten odottaa yhteyttä,
vastaanotettu
pilveen tai vaatii käyttäjän toimia. Onnistuneen lähetyksen tilana
näytetään ensimmäisessä toimituksessa **Vastaanotettu pilveen**.

Ajasta verkkoyhteyttä vaativa WorkManager-työ Room-tallennuksen jälkeen.
Työn syötteeksi riittää jonotietueen tunniste. Sovita odottava jono
ajastuksiin käynnistyksessä ja sovellukseen palattaessa, jotta katkos
tallennuksen ja ajastuksen välissä ei jätä raporttia lähettämättä.
Uusinta käyttää samaa raporttitunnistetta ja tallennettua JSONia.

Sido raportti ja jonotyö alkuperäiseen käyttäjään ja yritykseen.
Työ hakee ID-tokenin auth-sovittimelta lähetysyrityksen aikana samalle
käyttäjälle. Myös App Check -token hankitaan lähetysyrityksessä
sovitun suojausmallin mukaan. Kumpaakaan tokenia ei tallenneta
raportin tai lähetysjonon sisältöön. Yhteysvirhe ja
aikakatkaisu siirtävät raportin hallittuun uusintaan. Kirjautumistarve,
pysyvä hylkäys ja sisältöristiriita näkyvät käyttäjälle. Sovi
tunnusten vaihdon ja uloskirjautumisen vaikutus paikallisen datan
näkyvyyteen ja keskeneräisiin lähetyksiin.

Yhteinen sopimus Androidin ja palvelun välillä on versionoitu
JSON-siirtomuoto ja sen testiesimerkit. UI lukee paikallisesti
tallennettua tilaa. Palvelin validoi vastaanotetun raportin ja yritysrajan.

Pidä raportin kohdekenttä ja sen syöttötapa erillään, jotta myöhempi
valmis [kohdelista](module-and-desktop.md#myöhempi-kohdelista-ja-kuittikuvat)
voi täyttää saman raportin kohdetiedon.

Testaa oikealla kohdelaitteella verkoton kirjaus, lukitus lähetyshetkellä,
oman raportin luku ja uuden lisätyöraportin tekeminen samalle kohteelle.
Testaa myös sovelluksen sulkeminen, verkon palautuminen, kadonnut
pilvikuittaus, uusi käynnistys, katkos tallennuksen ja ajastuksen välissä
sekä uloskirjautuminen ja yritys- tai tunnusvaihto jonon ollessa kesken.
[WorkManagerin pysyvä taustatyö](https://developer.android.com/develop/background-work/background-tasks/persistent)
[Androidin offline-first-ohje](https://developer.android.com/topic/architecture/data-layer/offline-first) ·
[React Native -alustasovittimet](https://reactnative.dev/docs/native-platform)
