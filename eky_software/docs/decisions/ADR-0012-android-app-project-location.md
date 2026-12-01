# ADR-0012: Android-sovelluksen sijainti EKYn repositoriossa

## Tila

Hyväksytty 24.11.2026.

## Päätös

Työntekijän Kotlin-sovelluksen projektijuuri on Git-juuresta laskettuna
`eky_software/apps/mobile/`. Android Studio avaa tämän kansion itsenäisenä
Gradle-projektina. Sovellus rakennetaan ja testataan omasta projektijuurestaan.

## Perustelut

Sijainti noudattaa [ADR-0003:n monoreporakennetta](ADR-0003-technical-foundation.md#repo-malli),
jossa sovellukset kootaan `apps/`-kansioon. Android, pilvivälitys ja desktop
voivat käyttää samalta Git-revisiolta työraportin siirtosopimusta ja sen
testiesimerkkejä. Erillisessä repositoriossa sopimusversiot pitäisi
sovittaa yhteen repositorioiden välillä.

## Seuraukset

Android-toteuttaja käyttää samaa suhteellista polkua omassa työpuussaan.
Sovelluksen sisäiset vastuut kuvataan [Android-suunnitelmassa](../architecture/work-reports/android.md)
ja siirrettävä raportti [toimitussopimuksessa](../architecture/work-reports/android-delivery.md#yhteinen-v1-siirtosopimus).
