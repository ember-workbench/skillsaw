plugins { kotlin("jvm") version "2.1.0"; id("info.solidsoft.pitest") version "1.19.0" }
repositories { mavenCentral() }
dependencies { testImplementation(kotlin("test")) }
tasks.test { useJUnitPlatform() }
pitest { junit5PluginVersion.set("1.2.1") }
