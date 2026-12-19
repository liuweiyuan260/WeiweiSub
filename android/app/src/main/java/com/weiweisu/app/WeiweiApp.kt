package com.weiweisu.app

import android.app.Application

class WeiweiApp : Application() {
    lateinit var core: AppCore
        private set

    override fun onCreate() {
        super.onCreate()
        core = AppCore(this)
    }
}
