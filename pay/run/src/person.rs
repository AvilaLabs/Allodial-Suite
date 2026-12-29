//! A wallet with its folder and its nodes: what the app on a phone does around the wallet.

use crate::keep::Folder;
use crate::node::{catch_up, give, Node};
use crate::{now, random};
use std::io::{Error, Result};
use std::net::SocketAddr;
use std::path::Path;
use suite_core::crypto::Key;
use suite_pay::chain::Chain;
use suite_pay::keys::Account;
use suite_pay::purse::{Purse, LIMIT};
use suite_pay::rail::Who;
use suite_pay::wallet::Wallet;

pub struct Person {
    pub purse: Purse<Wallet>,
    folder: Folder,
    pub nodes: Vec<SocketAddr>,
}

impl Person {
    fn begin(wallet: Wallet, folder: Folder, nodes: &[SocketAddr]) -> Result<Person> {
        if !folder.all()?.is_empty() {
            return Err(Error::other("there is a wallet already"));
        }
        let mut p = Person { purse: Purse::new(wallet, LIMIT), folder, nodes: nodes.to_vec() };
        p.write()?;
        Ok(p)
    }

    /// The first phone of these words.
    pub fn new(seed: &[u8; 64], root: &Path, key: Key, nodes: &[SocketAddr]) -> Result<Person> {
        Person::begin(Wallet::new(Account::new(seed, 0), Chain::default()), Folder::open(root, key)?, nodes)
    }

    /// Another phone, with nothing but the words.
    pub fn restore(seed: &[u8; 64], root: &Path, key: Key, nodes: &[SocketAddr]) -> Result<Person> {
        Person::begin(Wallet::restore(seed, None, Chain::default()), Folder::open(root, key)?, nodes)
    }

    /// The wallet that is in this folder.
    pub fn open(root: &Path, key: Key, nodes: &[SocketAddr]) -> Result<Person> {
        let folder = Folder::open(root, key)?;
        let purse = Purse::open(&folder.all()?).ok_or_else(|| Error::other("the notes of the wallet are damaged"))?;
        Ok(Person { purse, folder, nodes: nodes.to_vec() })
    }

    pub fn write(&mut self) -> Result<()> {
        let changes = self.purse.changes();
        self.folder.write(&changes)?;
        self.purse.are_written(&changes);
        Ok(())
    }

    /// Hears what is new on the chain.
    pub fn look(&mut self, all: bool) -> Result<()> {
        let mut nodes: Vec<Node> = self.nodes.iter().filter_map(|a| Node::new(*a).ok()).collect();
        let end = catch_up(&mut self.purse.rail, &mut nodes, all, now());
        self.purse.tend(&mut random);
        self.write()?;
        end
    }

    /// Gives what waits to Bitcoin's network, each to one node.
    pub fn send(&mut self) -> Result<usize> {
        self.write()?;
        let mut n = 0;
        for (id, raw) in self.purse.sends() {
            let mut r = [0; 4];
            random(&mut r);
            let to = self.nodes[u32::from_le_bytes(r) as usize % self.nodes.len()];
            n += usize::from(give(to, &id, &raw)?);
        }
        Ok(n)
    }

    /// What goes to somebody through the conversation. The messenger would take it here.
    pub fn out(&mut self) -> Result<Vec<(Who, Vec<u8>)>> {
        self.write()?;
        let out = self.purse.out();
        out.iter().for_each(|o| self.purse.handed(o.0));
        self.write()?;
        Ok(out.into_iter().map(|o| (o.1, o.2)).collect())
    }
}
