import React from 'react'
import { motion } from 'framer-motion'
import { LogoHero } from '@/components/ui'

export function Splash() {
  return (
    <motion.div
      exit={{ opacity: 0, scale: 1.04 }}
      className="absolute inset-0 grid place-items-center"
    >
      <div className="flex flex-col items-center gap-4">
        <motion.div
          initial={{ scale: 0.7, opacity: 0, y: 12 }}
          animate={{ scale: 1, opacity: 1, y: 0 }}
          transition={{ type: 'spring', stiffness: 260, damping: 18 }}
        >
          <LogoHero size={96} />
        </motion.div>
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          transition={{ delay: 0.25 }}
          className="text-center"
        >
          <div className="text-xl font-extrabold tracking-tight text-slate-100">
            Sentry<span className="text-gradient">Vault</span>
          </div>
          <div className="mt-1 text-sm text-slate-500">Расшифровка хранилища…</div>
        </motion.div>
        <motion.div
          initial={{ opacity: 0, y: 8 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ delay: 0.4 }}
          className="h-1 w-40 overflow-hidden rounded-full bg-white/10"
        >
          <motion.div
            className="h-full rounded-full bg-gradient-to-r from-vault-500 to-vault-400"
            animate={{ x: ['-100%', '400%'] }}
            transition={{ repeat: Infinity, duration: 1.2, ease: 'easeInOut' }}
            style={{ width: '40%' }}
          />
        </motion.div>
      </div>
    </motion.div>
  )
}
